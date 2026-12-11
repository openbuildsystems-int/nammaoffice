# NammaOffice pod booking development

The proposed customer journey is: scan the pod's QR code, choose an available time, pay, receive an access PIN, and enter it at the terminal during the booking. The website manages the booking and payment; the Hikvision terminal checks the PIN and operates the connected electronic lock.

This is the implementation plan. The booking, payment and door integration described below are not implemented yet. A read-only terminal discovery tool is available at `scripts/pods/check-terminal.ts`.

## Existing project

| Part | Current implementation | Work needed for paid pod access |
| --- | --- | --- |
| Pod page | `/ipod-usage-booking` embeds a Zoho form for Reliance Mall, Salem | Decide whether to replace its form or give the new pod a separate booking URL |
| Website | Next.js App Router and TypeScript | Booking screens and server routes |
| Database | PostgreSQL with versioned migrations | Pods, rates, reservations, payments and access records |
| Background processing | Existing worker and pg-boss | Durable access provisioning, retries, reconciliation and expiry cleanup |
| Email | Existing Resend delivery infrastructure | Customer booking and access templates with delivery status |
| Payments and hardware | No automatic pod payment or terminal integration found | Gateway integration and secure communication with the terminal |

Three product decisions are pending: website booking versus retaining Zoho, payment provider, and fixed booking times versus a timer starting on first entry. The design below assumes a website booking with a fixed start and end time. Prices, slot length, refund rules, delivery channel and connectivity will be configured from the client's decisions; the existing pod's advertised price is not a price specification for the new pod.

## What the hardware evidence establishes

The exact DS-K1T343MFWX-BCKV datasheet lists ISAPI, Ethernet/Wi-Fi, a lock-control output and an exit-button input. It describes an access terminal that controls a separate compatible electronic lock. It does not explicitly establish remotely provisioned, time-limited PIN-only entry for this firmware. [Exact model datasheet](https://www.hikvision.com/content/dam/hikvision/en/support/regional-materials/nepal/DS-K1T343MFWX-BCKV_ValueSeriesFaceAccessTerminal_Datasheet_20240319.pdf).

The DS-K1T343 family manual describes platform-applied PIN codes and authentication using a PIN as a single credential. This makes the proposed design plausible, but family documentation does not confirm the exact BCKV firmware and configuration. [Hikvision family manual, sections 7.3.5 and 7.5.1](https://assets.hikvision.com/prd/public/all/doc/m000048813/UD24342B-B_Baseline_DS-K1T343-Series-Face-Recognition-Terminal_User-Manual_V1.0_20221128.PDF).

Hikvision's public ISAPI reference includes user records with `employeeNo`, `password`, a validity period and door permissions. API field availability and accepted authentication modes must be checked against the installed terminal. The supplied `UserInfo` example is a starting structure, not a verified request for this exact device. Use a unique employee number per access grant, a device-supported PIN format, an explicit time basis, and an access schedule confirmed on that device. Do not assume the example password or plan number will work. [Hikvision ISAPI user management reference](https://open.hikvision.com/hardware/v2/08%E5%8D%8F%E8%AE%AE%E9%80%8F%E4%BC%A0/%E6%98%8E%E7%9C%B8%E9%97%A8%E7%A6%81.html).

## Customer and system flow

```mermaid
flowchart TD
    A[Customer scans QR on pod] --> B[Website shows available times and price]
    B --> C[Customer chooses a time and pays]
    C --> D[Payment provider confirms payment to our server]
    D --> E[Server verifies payment and queues an access job]
    E --> F[Worker sends a temporary PIN and booking times to the terminal]
    F --> G{Terminal confirms access was saved}
    G -->|Yes| H[Website sends PIN by email or SMS]
    G -->|No| I[Booking stays access pending; retry and alert staff]
    H --> J[Customer enters PIN during booked time]
    J --> K[Terminal checks PIN and time and releases the lock briefly]
    K --> L[After end time the PIN no longer permits entry]
```

The payment webhook is the provider's notification to our server. It does not itself open the door. The server verifies the notification and records the work durably; a worker then programs access and arranges delivery. The PIN message is sent only after the terminal acknowledges provisioning and the integration verifies the stored grant.

The terminal must be reachable from the worker through a private network connection. If the site cannot provide that route, an on-site connector will be needed to collect authorized jobs from our server and communicate with the terminal locally. This is a deployment decision, not something a payment webhook solves.

After provisioning, local PIN and time checks should allow entry without a new cloud request, subject to testing the actual device. Time expiry denies further entry; it does not remove someone already inside. The inside exit must remain usable. A time-limited PIN may allow repeat entry during its validity period; one-time use is a separate requirement.

## Development order and completion criteria

| Stage | Build or verify | Complete when |
| --- | --- | --- |
| 1. Terminal proof | Read capabilities, identify PIN mode and supported format, check clock, provision one temporary guest | PIN alone works during its validity window, fails outside it, revocation works, relocking and inside exit work |
| 2. Reservations | Pod catalogue, configurable rates, slot availability, expiring checkout holds, booking contact details | Concurrent customers cannot reserve overlapping times; prices come from the server |
| 3. Payments | Server-created payment order, provider checkout, signed webhook, payment reconciliation | Invalid/replayed notifications cannot create access; payment amount, currency, order and status all match |
| 4. Access and delivery | Durable jobs, stable device guest ID, unique PIN, device acknowledgement, email/SMS delivery | Retried jobs do not create duplicate guests or issue a fresh PIN; messages are sent only for confirmed grants |
| 5. Operations and launch | Booking status, staff controls, alerts, cancellation/revocation, cleanup and deployment | Offline devices, delayed payments, failed messages and staff recovery have passed end-to-end tests |

The public booking page must not accept live payments for a pod until its access configuration passes stage 1. Development and gateway sandbox testing can proceed with a simulated terminal, with that limitation visible in test results.

## Database and backend design

Keep financial status, access status and message delivery status separate. A booking can be paid while its PIN is still waiting to be programmed; marking all three as successful together would hide failures.

| Record | Information to keep |
| --- | --- |
| Pod | Public identifier, site/time zone, rate configuration, operating hours, terminal reference and readiness |
| Reservation | Pod, start/end timestamps, hold expiry, customer contact, server-calculated amount/currency and customer status token hash |
| Payment | Provider, order/payment identifiers, booking relationship, verified amounts and status |
| Payment event | Unique provider event identifier, processing state and timestamps |
| Access grant | Booking, stable unique device employee number, encrypted PIN, validity, provisioning/revocation state and confirmation timestamps |
| Delivery | Grant/template reference, channel, retry state, provider delivery reference and outcome |
| Job and audit | Work type, booking reference, retry schedule, attempts and staff actions |

Use database transactions and a database-level overlap constraint for held/confirmed reservations. Expired holds must be released transactionally before accepting a new overlapping hold. Store instants in UTC, display the site's time zone, and convert explicitly to the terminal's supported time format. Check the terminal's clock and time zone before provisioning.

A payment arriving after its hold expires must re-check availability transactionally. If the slot was assigned to another customer, record the paid exception and enter the agreed refund/recovery process; do not issue overlapping access. Failed device provisioning also needs a bounded retry deadline and a staff recovery/refund path.

Proposed routes, to be adapted to the selected gateway:

- `GET /api/pods/[slug]/availability`: public availability and server-calculated prices.
- `POST /api/pod-bookings`: reserve a slot and create the payment order idempotently.
- `GET /api/pod-bookings/[reference]`: minimal customer status, protected by an unguessable booking token.
- `POST /api/payments/[provider]/webhook`: verify the provider signature over its required raw request body, then persist an idempotent event/job.
- Staff-only booking actions: inspect status, retry delivery, request revocation and manage exceptions using the existing authorization system.

Do not put terminal credentials, gateway secrets or PIN encryption keys in `NEXT_PUBLIC_` variables. Keep PINs out of logs and audit payloads. Store the PIN encrypted only for the period needed to provision and deliver it, then remove it according to the agreed retention policy. Avoid active PIN collisions on the same terminal and use a cryptographically secure generator within its confirmed limits.

Cancellation is not complete at the door until revocation is acknowledged. Keep a reservation's slot unavailable while an earlier grant could still permit entry. Natural device-enforced expiry limits access even if later cleanup is delayed; cleanup still needs to remove expired guest records to avoid exhausting device capacity.

## Run the first terminal check

Use a computer on the terminal's LAN or private network. The tool uses curl Digest authentication and makes four GET requests: device information, access capabilities, user-management capabilities and device time. It does not change users, settings or door state. Some firmware may not expose all four endpoints; a failed read does not by itself establish that PIN support is absent.

For the project's zsh shell, set the real device address and account locally. The password prompt hides input:

```zsh
export POD_TERMINAL_URL='https://192.168.1.50'
export POD_TERMINAL_USERNAME='admin'
read -rs 'POD_TERMINAL_PASSWORD?Terminal password: '
export POD_TERMINAL_PASSWORD
node --import tsx scripts/pods/check-terminal.ts
unset POD_TERMINAL_PASSWORD
```

The address above is an example, not a discovered device. HTTPS requires a trusted device certificate; use the configured device protocol on its private network. Credentials are passed to curl through stdin. Redirects are not followed, and authentication rejection stops further reads. Device responses are saved in a private local report under `.local/pod-terminal-checks/`; reports can contain device identifiers.

An exit code of 0 means all four reads returned parseable data. It does not certify PIN-only entry or timed access. Exit 2 means a read was incomplete or failed; exit 1 means a local/configuration error. Review the returned capabilities and run a controlled physical test before making the hardware compatibility decision.

The diagnostic's automated checks use a local simulated HTTP server with Digest authentication:

```sh
node --import tsx --test tests/pod-terminal-check.test.ts
```

## Physical test before enabling paid access

1. Record the actual model/firmware, PIN mode, accepted PIN limits, authentication options, clock and door schedule.
2. Create one temporary guest with a unique identifier and a short validity window using the supported API. Confirm it was stored with the intended permissions.
3. Test PIN entry without a card, face or employee number. Check denial before the start and after the end, and success during the window.
4. Verify the lock releases briefly and relocks, and the occupant can exit from inside.
5. Check a provisioned PIN during loss of internet and after a device restart; confirm the terminal retains the intended expiry behavior.
6. Revoke the guest, confirm denial, and remove the test record. Record the result before enabling live payment for that pod.

If the device requires employee number plus PIN, or its remotely supplied PIN cannot be used in the desired mode, revise the customer journey and integration decision before launch. The diagram is a proposed flow until these checks pass.
