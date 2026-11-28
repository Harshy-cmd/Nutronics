import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "fs";
import path from "path";

import { TrustBadge } from "../components/TrustBadge";
import { TagPill } from "../components/TagPill";
import { CareTeamNotice } from "../components/CareTeamNotice";
import { EmergencyCard, extractHelplineNumbers, toAsciiDigits } from "../components/EmergencyCard";

describe("TrustBadge Presentational Component", () => {
  it("renders nothing (null/empty) for null, undefined, and invalid labels", () => {
    expect(renderToStaticMarkup(<TrustBadge label={null} />)).toBe("");
    expect(renderToStaticMarkup(<TrustBadge label={undefined} />)).toBe("");
    expect(renderToStaticMarkup(<TrustBadge label="Doctor approved " />)).toBe(""); // trailing space
    expect(renderToStaticMarkup(<TrustBadge label="verified" />)).toBe("");
    expect(renderToStaticMarkup(<TrustBadge label="Verified" />)).toBe("");
    expect(renderToStaticMarkup(<TrustBadge label="AI-GENERATED" />)).toBe("");
    expect(renderToStaticMarkup(<TrustBadge label="" />)).toBe("");
    expect(renderToStaticMarkup(<TrustBadge label={123} />)).toBe("");
    expect(renderToStaticMarkup(<TrustBadge label={{}} />)).toBe("");
  });

  it("renders 'AI-generated' with teal styling, icon, and accessible text", () => {
    const html = renderToStaticMarkup(<TrustBadge label="AI-generated" />);
    expect(html).toContain("AI-generated");
    expect(html).toContain("trust-badge-ai-generated");
    expect(html).toContain("aria-hidden=\"true\"");
    expect(html).toContain("#e6f4f1"); // teal background
    expect(html).toContain("#0d5e56"); // teal text
  });

  it("renders 'Needs review' with amber styling, icon, and accessible text", () => {
    const html = renderToStaticMarkup(<TrustBadge label="Needs review" />);
    expect(html).toContain("Needs review");
    expect(html).toContain("trust-badge-needs-review");
    expect(html).toContain("aria-hidden=\"true\"");
    expect(html).toContain("#fef3c7"); // amber background
    expect(html).toContain("#78350f"); // amber text
  });

  it("renders 'Doctor approved' with green check icon and accessible text", () => {
    const html = renderToStaticMarkup(<TrustBadge label="Doctor approved" />);
    expect(html).toContain("Doctor approved");
    expect(html).toContain("trust-badge-doctor-approved");
    expect(html).toContain("aria-hidden=\"true\"");
    expect(html).toContain("#dcfce7"); // green background
    expect(html).toContain("#14532d"); // green text
  });

  it("supports localized strings when lang is passed", () => {
    const hiHtml = renderToStaticMarkup(<TrustBadge label="AI-generated" lang="hi" />);
    expect(hiHtml).toContain("एआई द्वारा जनरेट किया गया");

    const knHtml = renderToStaticMarkup(<TrustBadge label="Doctor approved" lang="kn" />);
    expect(knHtml).toContain("ವೈದ್ಯರಿಂದ ಅನುಮೋದಿಸಲಾಗಿದೆ");
  });
});

describe("TagPill Presentational Component", () => {
  it("rejects unknown tags and non-string inputs", () => {
    expect(renderToStaticMarkup(<TagPill tag={null} />)).toBe("");
    expect(renderToStaticMarkup(<TagPill tag={undefined} />)).toBe("");
    expect(renderToStaticMarkup(<TagPill tag="AI" />)).toBe("");
    expect(renderToStaticMarkup(<TagPill tag="Verified" />)).toBe("");
    expect(renderToStaticMarkup(<TagPill tag="Doctor approved" />)).toBe("");
    expect(renderToStaticMarkup(<TagPill tag="Offline Guidance" />)).toBe(""); // wrong casing
    expect(renderToStaticMarkup(<TagPill tag="" />)).toBe("");
    expect(renderToStaticMarkup(<TagPill tag={42} />)).toBe("");
  });

  it("renders 'Offline guidance' in neutral gray", () => {
    const html = renderToStaticMarkup(<TagPill tag="Offline guidance" />);
    expect(html).toContain("Offline guidance");
    expect(html).toContain("tag-pill");
    expect(html).toContain("#f1f5f9"); // neutral slate background
    expect(html).toContain("#334155"); // neutral slate text
  });

  it("renders 'Safety guidance' in neutral gray", () => {
    const html = renderToStaticMarkup(<TagPill tag="Safety guidance" />);
    expect(html).toContain("Safety guidance");
    expect(html).toContain("tag-pill");
    expect(html).toContain("#f1f5f9");
    expect(html).toContain("#334155");
  });

  it("supports localization for allowed tags", () => {
    const hiHtml = renderToStaticMarkup(<TagPill tag="Offline guidance" lang="hi" />);
    expect(hiHtml).toContain("ऑफ़लाइन मार्गदर्शन");

    const knHtml = renderToStaticMarkup(<TagPill tag="Safety guidance" lang="kn" />);
    expect(knHtml).toContain("ಸುರಕ್ಷತಾ ಮಾರ್ಗದರ್ಶನ");
  });
});

describe("CareTeamNotice Presentational Component", () => {
  it("renders variant (a) when trustLabel is 'Needs review'", () => {
    const html = renderToStaticMarkup(
      <CareTeamNotice
        trustLabel="Needs review"
        requiresDoctorReview={true}
        offlineGuidance={false}
      />
    );
    expect(html).toContain(
      "A clinician may review this answer. Please check with your care team before changing your diet or medicines."
    );
    expect(html).not.toContain("approved");
  });

  it("renders variant (b) when trustLabel is null and requiresDoctorReview is true", () => {
    const html = renderToStaticMarkup(
      <CareTeamNotice
        trustLabel={null}
        requiresDoctorReview={true}
        reviewState="NONE"
      />
    );
    expect(html).toContain("Sent to your care team for review.");
    expect(html).not.toContain("approved");
  });

  it("renders variant (b) when trustLabel is null and reviewState is 'PENDING'", () => {
    const html = renderToStaticMarkup(
      <CareTeamNotice
        trustLabel={null}
        requiresDoctorReview={false}
        reviewState="PENDING"
      />
    );
    expect(html).toContain("Sent to your care team for review.");
  });

  it("renders variant (c) when offlineGuidance is true and aiConsentOff is true and no review is pending", () => {
    const html = renderToStaticMarkup(
      <CareTeamNotice
        trustLabel={null}
        requiresDoctorReview={false}
        reviewState="NONE"
        offlineGuidance={true}
        aiConsentOff={true}
      />
    );
    expect(html).toContain("care-team-notice-offline-ai-off");
    expect(html).toContain("AI answers are off, so this is general guidance.");
    expect(html).not.toContain("approved");
  });

  it("renders 'Sent to your care team for review.' for offline reply with requiresDoctorReview=true and null trustLabel", () => {
    const htmlConsentOn = renderToStaticMarkup(
      <CareTeamNotice
        trustLabel={null}
        requiresDoctorReview={true}
        reviewState="NONE"
        offlineGuidance={true}
        aiConsentOff={false}
      />
    );
    expect(htmlConsentOn).toContain("care-team-notice-pending-review");
    expect(htmlConsentOn).toContain("Sent to your care team for review.");
    expect(htmlConsentOn).not.toContain("A clinician may review");

    const htmlConsentOff = renderToStaticMarkup(
      <CareTeamNotice
        trustLabel={null}
        requiresDoctorReview={true}
        reviewState="NONE"
        offlineGuidance={true}
        aiConsentOff={true}
      />
    );
    expect(htmlConsentOff).toContain("care-team-notice-pending-review");
    expect(htmlConsentOff).toContain("Sent to your care team for review.");
    expect(htmlConsentOff).not.toContain("AI answers are off, so this is general guidance.");
  });

  it("renders 'Needs review' notice on offline replies when trustLabel is 'Needs review'", () => {
    const html = renderToStaticMarkup(
      <CareTeamNotice
        trustLabel="Needs review"
        requiresDoctorReview={true}
        reviewState="PENDING"
        offlineGuidance={true}
        aiConsentOff={false}
      />
    );
    expect(html).toContain("care-team-notice-needs-review");
    expect(html).toContain("A clinician may review this answer. Please check with your care team before changing your diet or medicines.");
  });

  it("renders nothing when no variant condition is met", () => {
    // Normal AI answer with doctor review not needed
    expect(
      renderToStaticMarkup(
        <CareTeamNotice
          trustLabel="AI-generated"
          requiresDoctorReview={false}
          reviewState="NONE"
          offlineGuidance={false}
          aiConsentOff={false}
        />
      )
    ).toBe("");

    // Offline guidance with consent granted
    expect(
      renderToStaticMarkup(
        <CareTeamNotice
          trustLabel={null}
          requiresDoctorReview={false}
          reviewState="NONE"
          offlineGuidance={true}
          aiConsentOff={false}
        />
      )
    ).toBe("");
  });

  it("never claims a doctor has approved anything across all variants", () => {
    const vA = renderToStaticMarkup(<CareTeamNotice trustLabel="Needs review" />);
    const vB = renderToStaticMarkup(<CareTeamNotice trustLabel={null} requiresDoctorReview={true} />);
    const vC = renderToStaticMarkup(<CareTeamNotice offlineGuidance={true} aiConsentOff={true} />);

    expect(vA).not.toMatch(/approved|verified/i);
    expect(vB).not.toMatch(/approved|verified/i);
    expect(vC).not.toMatch(/approved|verified/i);
  });
});

describe("EmergencyCard Presentational Component", () => {
  it("extracts tel links from a reply containing 112 and 108", () => {
    const reply = "Critical alert: Patient experiencing acute chest distress. Please call 112 or 108 immediately.";
    const links = extractHelplineNumbers(reply);
    expect(links).toEqual([
      { raw: "112", tel: "112" },
      { raw: "108", tel: "108" },
    ]);

    const html = renderToStaticMarkup(<EmergencyCard reply={reply} />);
    expect(html).toContain('href="tel:112"');
    expect(html).toContain('href="tel:108"');
    expect(html).toContain("Call 112");
    expect(html).toContain("Call 108");
  });

  it("extracts 0 tel links from a reply containing no numbers", () => {
    const reply = "Please proceed immediately to the nearest emergency department or call your local emergency services.";
    const links = extractHelplineNumbers(reply);
    expect(links).toHaveLength(0);

    const html = renderToStaticMarkup(<EmergencyCard reply={reply} />);
    expect(html).not.toContain('href="tel:');
    expect(html).not.toContain("emergency-actions");
    expect(html).toContain(reply);
  });

  it("ignores nutrition portions and time measurements, extracting only helplines", () => {
    const reply =
      "Severe hypoglycemia emergency: If conscious, administer 15 grams fast-acting sugar (3-4 teaspoons) and recheck in 15 minutes. If unconscious, call 112 immediately.";
    const links = extractHelplineNumbers(reply);
    expect(links).toEqual([{ raw: "112", tel: "112" }]);

    const html = renderToStaticMarkup(<EmergencyCard reply={reply} />);
    expect(html).toContain('href="tel:112"');
    expect(html).not.toContain('href="tel:15"');
    expect(html).not.toContain('href="tel:3"');
    expect(html).not.toContain('href="tel:4"');
  });

  it("extracts standard Indian toll-free and mobile helplines from Tele-MANAS text", () => {
    const reply =
      "Please contact Tele-MANAS (14416 or toll-free 1800-891-4416) or the Vandrevala Foundation (+91 9999 666 555). In immediate danger, call 112.";
    const links = extractHelplineNumbers(reply);
    expect(links).toEqual([
      { raw: "14416", tel: "14416" },
      { raw: "1800-891-4416", tel: "18008914416" },
      { raw: "+91 9999 666 555", tel: "+919999666555" },
      { raw: "112", tel: "112" },
    ]);

    const html = renderToStaticMarkup(<EmergencyCard reply={reply} />);
    expect(html).toContain('href="tel:18008914416"');
    expect(html).toContain('href="tel:+919999666555"');
    expect(html).toContain('href="tel:14416"');
    expect(html).toContain('href="tel:112"');
  });

  it("normalizes Devanagari and Kannada digits to ASCII in tel: href while keeping raw digits for display", () => {
    expect(toAsciiDigits("०१२३४५६७८९")).toBe("0123456789");
    expect(toAsciiDigits("೦೧೨೩೪೫೬೭೮೯")).toBe("0123456789");

    // Devanagari 112 and 1800
    const hindiReply = "कृपया आपातकाल में ११२ पर कॉल करें या टोल-फ्री १८००-८९१-४४१६ पर संपर्क करें।";
    const hindiLinks = extractHelplineNumbers(hindiReply);
    expect(hindiLinks).toEqual([
      { raw: "११२", tel: "112" },
      { raw: "१८००-८९१-४४१६", tel: "18008914416" },
    ]);
    const hindiHtml = renderToStaticMarkup(<EmergencyCard reply={hindiReply} />);
    expect(hindiHtml).toContain('href="tel:112"');
    expect(hindiHtml).toContain('href="tel:18008914416"');
    expect(hindiHtml).toContain("११२");
    expect(hindiHtml).toContain("१८००-८९१-४४१६");

    // Kannada 112 and 108
    const kannadaReply = "ದಯವಿಟ್ಟು ತಕ್ಷಣ ೧೧೨ ಅಥವಾ ೧೦೮ ಗೆ ಕರೆ ಮಾಡಿ.";
    const kannadaLinks = extractHelplineNumbers(kannadaReply);
    expect(kannadaLinks).toEqual([
      { raw: "೧೧೨", tel: "112" },
      { raw: "೧೦೮", tel: "108" },
    ]);
    const kannadaHtml = renderToStaticMarkup(<EmergencyCard reply={kannadaReply} />);
    expect(kannadaHtml).toContain('href="tel:112"');
    expect(kannadaHtml).toContain('href="tel:108"');
    expect(kannadaHtml).toContain("೧೧೨");
    expect(kannadaHtml).toContain("೧೦೮");

    // Nutrition numbers in Devanagari/Kannada are rejected
    const hypoDevanagari = "१५ ग्राम चीनी लें और १५ मिनट बाद जांचें। तुरंत ११२ डायल करें।";
    const hypoDevanagariLinks = extractHelplineNumbers(hypoDevanagari);
    expect(hypoDevanagariLinks).toEqual([{ raw: "११२", tel: "112" }]);

    const hypoKannada = "೧೫ ಗ್ರಾಂ ಸಕ್ಕರೆ ನೀಡಿ ಮತ್ತು ೧೫ ನಿಮಿಷಗಳ ನಂತರ ಮರುಪರಿಶೀಲಿಸಿ. ತಕ್ಷಣ ೧೧೨ ಗೆ ಕರೆ ಮಾಡಿ.";
    const hypoKannadaLinks = extractHelplineNumbers(hypoKannada);
    expect(hypoKannadaLinks).toEqual([{ raw: "೧೧೨", tel: "112" }]);
  });

  it("renders server reply strictly as plain text (no unescaped html)", () => {
    const dangerousReply = "Emergency alert: <img src='x' onerror='alert(1)'> Call 112.";
    const html = renderToStaticMarkup(<EmergencyCard reply={dangerousReply} />);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=&#x27;x&#x27; onerror=&#x27;alert(1)&#x27;&gt;");
  });
});

describe("Client Security Scan (dangerouslySetInnerHTML)", () => {
  it("verifies that no client component or page uses dangerouslySetInnerHTML", () => {
    const clientSrc = path.resolve(__dirname, "..");
    const forbiddenPattern = ["dangerously", "SetInnerHTML"].join("");
    const matches: string[] = [];

    function scanDir(dir: string) {
      const files = fs.readdirSync(dir);
      for (const file of files) {
        const fullPath = path.join(dir, file);
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          // Do not scan test directory itself
          if (file === "__tests__" || file === "node_modules") continue;
          scanDir(fullPath);
        } else if (/\.(tsx|ts|jsx|js)$/.test(file)) {
          const content = fs.readFileSync(fullPath, "utf-8");
          if (content.includes(forbiddenPattern)) {
            matches.push(fullPath);
          }
        }
      }
    }

    scanDir(clientSrc);
    expect(matches).toEqual([]);
  });
});
