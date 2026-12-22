// Claim Kit — everything a person needs to actually claim the remedy.
import type { Candidate, ClaimKit, ExtractedFields, JudgeOutput } from "./types";
import { extractEmails, extractPhones, firstSentence, hostOf } from "./text";

function icsEscape(s: string): string {
  return String(s || "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function icsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function buildIcs(opts: { title: string; description: string; url: string | null; daysFromNow: number; uid: string }): string {
  const start = new Date(Date.now() + opts.daysFromNow * 86_400_000);
  start.setUTCHours(14, 0, 0, 0); // 10:00 ET / 11:00 KST-ish — a sensible "do it in the morning" slot
  const end = new Date(start.getTime() + 20 * 60_000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//RecallRadar//Claim Kit//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${opts.uid}`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsEscape(opts.title)}`,
    `DESCRIPTION:${icsEscape(opts.description)}`,
    opts.url ? `URL:${opts.url}` : "",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  return lines.join("\r\n") + "\r\n";
}

function firmName(cand: Candidate | null): string {
  if (!cand) return "";
  const first = cand.source === "CPSC" ? cand.contact.split(/toll-free|at \d|email|online|or at/i)[0].trim() : "";
  if (first && first.length <= 60) return first;
  return cand.title.split(/ — | - /)[0].slice(0, 60).trim();
}

function remedyRequestText(options: string[]): string {
  const map: Record<string, string> = {
    Refund: "a full refund",
    Replace: "a free replacement",
    Repair: "the free repair",
  };
  const parts = options.map((o) => map[o] || o.toLowerCase());
  if (!parts.length) return "the remedy described in the official notice";
  return parts.join(" or ");
}

export function buildClaimKit(
  fields: ExtractedFields,
  verdict: JudgeOutput,
  best: Candidate | null,
  extras: { inputKind: "sample" | "photo" | "text" | "vehicle"; imageAttached: boolean },
): ClaimKit {
  const brand = fields.brand || fields.vehicle_make || "product";
  const product = fields.product_name || fields.vehicle_model || "";
  const modelLine = [fields.model, fields.vehicle_year && `${fields.vehicle_year} model year`].filter(Boolean).join(" · ");
  const officialUrl = verdict.claimUrl || best?.url || "";

  if (verdict.verdict === "NOT FOUND" || !best) {
    const checklist = [
      "No recall matched — nothing to claim today.",
      "Keep this product on your watchlist and re-check after new CPSC, FDA, or NHTSA publications.",
      "If the product is damaged, overheating, or has injured someone, report it at SaferProducts.gov.",
      "Sign up for official CPSC recall alerts at cpsc.gov.",
    ];
    return {
      emailTo: "",
      emailSubject: "",
      emailBody: "",
      checklist,
      claimUrl: "https://www.saferproducts.gov/",
      icsFilename: "recallradar-recheck.ics",
      icsContent: buildIcs({
        title: `Re-check recall status: ${brand} ${product}`.trim(),
        description: `No recall matched on the last RecallRadar check. Re-run the check to see if a recall was published since.\n\nOfficial sources: CPSC SaferProducts.gov; FDA openFDA enforcement; NHTSA recalls.`,
        url: "https://www.saferproducts.gov/",
        daysFromNow: 30,
        uid: `recallradar-${Date.now()}@recallradar`,
      }),
    };
  }

  const contactText = `${best.contact} ${best.remedy}`;
  const emails = extractEmails(contactText);
  const phones = extractPhones(contactText);
  const emailTo = emails[0] || "";
  const phone = phones[0] || "";
  const firm = firmName(best);
  const remedyFirst = firstSentence(verdict.remedy || best.remedy, 320);
  const isVehicle = extras.inputKind === "vehicle" || best.source === "NHTSA";

  const subject = `Recall remedy request — ${verdict.recallId} (${brand} ${product})`.replace(/\s+/g, " ").trim();

  const lines: string[] = [];
  lines.push(`Hello${firm ? ` ${firm} team` : ""},`);
  lines.push("");
  if (verdict.verdict === "CHECK DETAILS") {
    lines.push(`I'm checking whether my product is covered by the ${best.source} recall ${verdict.recallId} (${best.url}).`);
  } else {
    lines.push(`I own the product below and I believe it is covered by the ${best.source} recall ${verdict.recallId} (${best.url}).`);
  }
  lines.push("");
  lines.push("My product:");
  lines.push(`- Brand: ${brand}`);
  if (product) lines.push(`- Product: ${product}`);
  if (modelLine) lines.push(`- Model: ${modelLine}`);
  if (fields.lot_code) lines.push(`- Lot code: ${fields.lot_code}`);
  if (fields.date_code) lines.push(`- Date code: ${fields.date_code}`);
  if (fields.serial) lines.push(`- Serial: ${fields.serial}`);
  if (fields.upc) lines.push(`- UPC: ${fields.upc}`);
  lines.push("- Purchased: [store / date]");
  lines.push("");
  if (remedyFirst) {
    lines.push(`The official notice says the remedy is: "${remedyFirst}"`);
    lines.push("");
  }
  if (verdict.verdict === "CHECK DETAILS") {
    lines.push(
      verdict.clarifying_question
        ? `The recall appears to cover specific model codes — ${verdict.clarifying_question} Could you confirm whether my unit is included and what the next step is?`
        : "Could you confirm whether my unit is included in this recall and what the next step is?",
    );
  } else {
    lines.push(`I'd like to request ${remedyRequestText(verdict.remedyOptions || best.remedyOptions)} under this recall.`);
    if (extras.imageAttached) lines.push("I have attached a photo of the label / model plate.");
    lines.push("");
    lines.push("Please let me know the next steps and any reference number you need.");
  }
  lines.push("");
  lines.push("Thank you,");
  lines.push("[Your name]");
  lines.push("[Phone]");
  lines.push("[Email]");
  if (extras.imageAttached) lines.push("[Attachment: photo of label]");

  const checklist: string[] = [];
  checklist.push(
    verdict.verdict === "CHECK DETAILS"
      ? "Before claiming: find the model / SKU code printed on the label and re-run the check (or reply with it)."
      : "Stop using the product right now.",
  );
  checklist.push("Photograph the label / model plate — include any lot, date, or serial code.");
  if (officialUrl) checklist.push(`Open the official remedy page: ${officialUrl}`);
  if (emailTo) checklist.push(`Send the drafted email to ${emailTo}`);
  else if (phone) checklist.push(`Call ${phone}`);
  if (verdict.remedy && /recalled/i.test(verdict.remedy) && /(marker|write|mark)/i.test(verdict.remedy)) {
    checklist.push("Write “Recalled” on the product with a permanent marker — only as the notice instructs.");
  }
  if (verdict.remedy && /do not (throw|dispose)/i.test(verdict.remedy)) {
    checklist.push("Do not put it in the trash or curbside recycling — follow the notice's battery disposal instructions.");
  }
  if (isVehicle) checklist.push("Call the manufacturer's recall hotline or an authorized dealer and quote the campaign number.");
  checklist.push("Keep the product and its packaging until the remedy is confirmed.");
  checklist.push("If the product caused an injury or an incident, report it at SaferProducts.gov.");

  const icsTitle =
    verdict.verdict === "CHECK DETAILS"
      ? `Check model code + claim: ${verdict.recallId} (${brand} ${product})`
      : `File recall claim: ${verdict.recallId} (${brand} ${product})`;
  const icsDesc = [
    `${best.source} recall ${verdict.recallId} — ${verdict.headline || best.title}`,
    remedyFirst ? `Remedy: ${remedyFirst}` : "",
    officialUrl ? `Official notice: ${officialUrl}` : "",
    emailTo ? `Email: ${emailTo}` : phone ? `Phone: ${phone}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    emailTo,
    emailSubject: subject,
    emailBody: lines.join("\n"),
    checklist,
    claimUrl: verdict.claimUrl || null,
    icsFilename: `recallradar-${verdict.recallId || "claim"}.ics`,
    icsContent: buildIcs({
      title: icsTitle,
      description: icsDesc,
      url: officialUrl || null,
      daysFromNow: 2,
      uid: `recallradar-${verdict.recallId || "claim"}-${Date.now()}@recallradar`,
    }),
  };
}

export function claimHost(url: string | null): string {
  if (!url) return "";
  return hostOf(url);
}
