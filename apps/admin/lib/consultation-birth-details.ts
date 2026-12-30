export type ConsultationBirthDetailSource =
  | "submitted"
  | "linked-profile"
  | "missing";

export interface ConsultationBirthDetail {
  value: string | null;
  source: ConsultationBirthDetailSource;
}

export interface ConsultationBirthDetails {
  date: ConsultationBirthDetail;
  time: ConsultationBirthDetail;
  place: ConsultationBirthDetail;
}

function resolveDetail(
  submitted: string | null,
  linkedProfile: string | null,
): ConsultationBirthDetail {
  if (submitted?.trim()) {
    return { value: submitted, source: "submitted" };
  }

  if (linkedProfile?.trim()) {
    return { value: linkedProfile, source: "linked-profile" };
  }

  return { value: null, source: "missing" };
}

export function resolveConsultationBirthDetails(input: {
  submittedBirthDate: string | null;
  submittedBirthTime: string | null;
  submittedBirthPlace: string | null;
  linkedProfile: {
    dateOfBirth: string;
    timeOfBirth: string | null;
    placeName: string | null;
  } | null;
}): ConsultationBirthDetails {
  return {
    date: resolveDetail(
      input.submittedBirthDate,
      input.linkedProfile?.dateOfBirth ?? null,
    ),
    time: resolveDetail(
      input.submittedBirthTime,
      input.linkedProfile?.timeOfBirth ?? null,
    ),
    place: resolveDetail(
      input.submittedBirthPlace,
      input.linkedProfile?.placeName ?? null,
    ),
  };
}

export function formatSubmittedBirthDate(value: string | null): string {
  if (!value?.trim()) return "Not provided";
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!dateOnly) return value;

  const year = Number(dateOnly[1]);
  const month = Number(dateOnly[2]);
  const day = Number(dateOnly[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return value;
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
