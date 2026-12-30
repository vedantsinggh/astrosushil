import { describe, expect, it } from "vitest";
import {
  formatSubmittedBirthDate,
  resolveConsultationBirthDetails,
} from "../../../admin/lib/consultation-birth-details";

describe("Admin consultation birth details", () => {
  it("formats the submitted ISO date in a readable Indian date format", () => {
    expect(formatSubmittedBirthDate("1992-04-17")).toBe("17 April 1992");
  });

  it("does not invent or normalize unavailable or invalid details", () => {
    expect(formatSubmittedBirthDate(null)).toBe("Not provided");
    expect(formatSubmittedBirthDate("")).toBe("Not provided");
    expect(formatSubmittedBirthDate("1992-02-31")).toBe("1992-02-31");
    expect(formatSubmittedBirthDate("17/04/1992")).toBe("17/04/1992");
  });

  it("uses only the booking's explicitly linked profile as a labeled read-only fallback", () => {
    expect(
      resolveConsultationBirthDetails({
        submittedBirthDate: null,
        submittedBirthTime: "08:35",
        submittedBirthPlace: null,
        linkedProfile: {
          dateOfBirth: "1992-04-17",
          timeOfBirth: "07:00",
          placeName: "Pune, Maharashtra",
        },
      }),
    ).toEqual({
      date: { value: "1992-04-17", source: "linked-profile" },
      time: { value: "08:35", source: "submitted" },
      place: { value: "Pune, Maharashtra", source: "linked-profile" },
    });
  });

  it("does not search or substitute profile data when the booking has no linked profile", () => {
    expect(
      resolveConsultationBirthDetails({
        submittedBirthDate: null,
        submittedBirthTime: null,
        submittedBirthPlace: null,
        linkedProfile: null,
      }),
    ).toEqual({
      date: { value: null, source: "missing" },
      time: { value: null, source: "missing" },
      place: { value: null, source: "missing" },
    });
  });
});
