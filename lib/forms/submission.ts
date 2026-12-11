const RETRY_MESSAGE = "We could not confirm your submission. Your details are still here. Please try again, or call +91 9092109213.";

const FIELD_LABELS: Record<string, string> = {
  companyName: "company name", bookingPersonName: "booking person's name", bookingPersonContact: "contact number",
  bookingPersonEmail: "email address", venue: "venue", room: "room", purpose: "purpose", numParticipants: "number of participants",
  bookingDateTime: "booking date and time", natureOfBusiness: "nature of business", addressLine1: "address",
  contactName: "contact person's name", contactNumber: "contact number", email: "email address", website: "website",
  companyEmail: "company email", companyPhone: "company phone", teamSize: "team size", seatsRequired: "number of seats",
  areaInterest: "area of interest", startDate: "start date", endDate: "end date", vendorName: "vendor name", category: "service category",
  contactPersonPhone: "contact person's phone", contactPersonEmail: "contact person's email", ifscCode: "IFSC code",
  accountNumber: "account number", branchCity: "bank branch and city", panName: "name on the PAN card", panNumber: "PAN number",
  bankName: "bank name", accountHolderName: "account holder's name", companyAddress: "company address", serviceSpecialization: "service and specialization",
  personName: "your name", phone: "phone number", ticketTitle: "ticket title", branch: "branch", area: "area", description: "description",
};

/** Keep provider details, schema dumps and malformed response bodies out of the form. */
export function publicFormError(status: number, body: unknown): string {
  if (status === 429) return "Too many submissions. Please wait 15 minutes before trying again. Your details are still here.";
  if (status === 413) return "Each attachment must be 5 MB or smaller. Please choose a smaller file and try again.";
  if (status >= 500 || status < 400) return RETRY_MESSAGE;
  const value = body && typeof body === "object" && "error" in body ? body.error : null;
  if (typeof value !== "string" || !value.trim() || value.length > 300 || /[\r\n{}<>]|regex|pattern|stack|constraint|sqlstate/i.test(value)) return RETRY_MESSAGE;
  const missing = /^Missing field: (\w+)$/.exec(value);
  if (missing) return FIELD_LABELS[missing[1]] ? `Please enter the ${FIELD_LABELS[missing[1]]}.` : "Please complete the required fields and try again.";
  return value;
}

export function submissionConfirmed(response: Pick<Response, "ok">, body: unknown): boolean {
  return response.ok && !!body && typeof body === "object" && "success" in body && body.success === true;
}
