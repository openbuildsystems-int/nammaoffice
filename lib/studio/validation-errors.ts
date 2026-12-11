import { z, type ZodIssue } from "zod";

export type ValidationFailure = { error: string; fieldErrors: Record<string, string[]> };

const labels: Record<string, string> = {
  _form: "Form", id: "Item", kind: "Content type", action: "Action", page: "Page",
  body: "Content", slug: "URL slug", citySlug: "City URL", cityName: "City name",
  location: "Location", name: "Name", email: "Email", phone: "Phone number",
  title: "Title", excerpt: "Summary", date: "Date", scheduledAt: "Publication date",
  startsAt: "Display start date", endsAt: "Display end date", revision: "Settings version",
  version: "Saved version", revisionId: "Revision", coverMediaId: "Cover image",
  mediaId: "Image", mobileMediaId: "Mobile image", coverAlt: "Cover image description",
  alt: "Image description", gallery: "Gallery images", existingImages: "Centre images",
  seoTitle: "Search title", seoDescription: "Search description", videoUrl: "Video URL",
  authorName: "Author name", operatingHours: "Opening hours", mapQuery: "Map address",
  ctaLabel: "Button label", ctaUrl: "Button URL", quote: "Testimonial", order: "Display order",
  modules: "Module access", module: "Module", head_user_ids: "Module heads",
  additional_emails: "Notification emails", purpose: "Image purpose", options: "Image adjustments",
  processingVersion: "Image processing version", crop: "Image crop", x: "Horizontal position",
  y: "Vertical position", key: "Location code", inputs: "Proposal details",
};

function fieldLabel(path: PropertyKey[]) {
  if (!path.length) return "";
  return path.map(part => typeof part === "number" ? `item ${part + 1}` : labels[String(part)] ||
    String(part).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " "))
    .join(" · ").replace(/^./, value => value.toUpperCase());
}

// Recognize Zod's generated English messages, rather than replacing intentional
// domain guidance such as the custom slug, crop or module-selection messages.
const englishError = z.locales.en().localeError;
function defaultMessage(issue: ZodIssue) {
  const generated = englishError({ ...issue, input: undefined });
  const message = typeof generated === "string" ? generated : generated?.message;
  // Final issues omit input values. Only the invalid-type default depends on
  // those values, so recognize its fixed template without returning it to users.
  return issue.message === message || issue.code === "invalid_type" && /^Invalid input: expected \S+, received \S+$/.test(issue.message);
}

function guidance(issue: ZodIssue) {
  if (issue.code === "custom" || !defaultMessage(issue)) return issue.message;
  switch (issue.code) {
    case "invalid_type":
      if (issue.message.endsWith("received undefined")) return "This field is required.";
      if (issue.expected === "string") return "Enter text for this field.";
      if (issue.expected === "number") return "Enter a valid number.";
      if (issue.expected === "int") return "Enter a whole number.";
      if (issue.expected === "boolean") return "Choose yes or no.";
      if (issue.expected === "array") return "Choose items from the available options.";
      return "Check this field and try again.";
    case "invalid_format":
      if (issue.format === "email") return "Enter a valid email address, such as name@example.com.";
      if (issue.format === "url") return "Enter a complete http or https URL.";
      if (issue.format === "uuid") return "Choose a valid item. Reload the page if it is no longer available.";
      if (issue.format === "datetime") return "Choose a valid date and time.";
      if (issue.format === "date") return "Choose a valid date.";
      return "Check the format of this field and try again.";
    case "too_small":
    case "too_big": {
      const small = issue.code === "too_small", limit = small ? issue.minimum : issue.maximum;
      if (issue.origin === "string") {
        if (small && limit === 1) return "This field cannot be blank.";
        return small ? `Enter at least ${limit} characters.` : `Use ${limit} ${limit === 1 ? "character" : "characters"} or fewer.`;
      }
      if (issue.origin === "array") return small ? `Choose at least ${limit} ${limit === 1 ? "item" : "items"}.` : `Choose no more than ${limit} ${limit === 1 ? "item" : "items"}.`;
      const comparison = small ? issue.inclusive ? "at least" : "greater than" : issue.inclusive ? "no more than" : "less than";
      return `Enter a value ${comparison} ${limit}.`;
    }
    case "invalid_value": return "Choose one of the available options.";
    case "unrecognized_keys": return "This form contains unsupported fields. Reload the page and try again.";
    case "not_multiple_of": return `Enter a multiple of ${issue.divisor}.`;
    default: return "Check this field and try again.";
  }
}

function expand(issue: ZodIssue, prefix: PropertyKey[] = []): ZodIssue[] {
  const path = [...prefix, ...issue.path];
  if (issue.code === "invalid_union" && issue.errors?.length && defaultMessage(issue)) {
    // Optional text fields commonly accept either valid text or an empty string.
    // Reporting the empty-literal alternative hides the useful validation error.
    const branches = issue.errors.filter(branch => !branch.every(child => child.code === "invalid_value" && child.values.length === 1 && child.values[0] === ""));
    const candidates = branches.length ? branches : issue.errors;
    const best = [...candidates].sort((a, b) => a.length - b.length)[0];
    return best.flatMap(child => expand(child, path));
  }
  return [{ ...issue, path }];
}

/** Public API errors contain guidance and field paths, never schema patterns or input values. */
export function validationFailure(issues: readonly ZodIssue[]): ValidationFailure {
  const fieldErrors: Record<string, string[]> = Object.create(null);
  let error = "Check the entered values and try again.";
  for (const issue of issues.flatMap(item => expand(item)).slice(0, 20)) {
    const path = issue.path.map(String).join(".") || "_form";
    const label = fieldLabel(issue.path), message = guidance(issue);
    const contextual = label ? `${label}: ${message}` : message;
    if (!Object.keys(fieldErrors).length) error = contextual;
    const messages = fieldErrors[path] ||= [];
    if (!messages.includes(contextual)) messages.push(contextual);
  }
  return { error, fieldErrors };
}
