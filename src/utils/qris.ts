export interface TLVTag {
  tag: string;
  value: string;
}

/**
 * CRC16-CCITT (polynomial 0x1021, initial value 0xFFFF) per EMVCo QRIS spec.
 */
export function crc16ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function parseTLV(payload: string): TLVTag[] {
  const tags: TLVTag[] = [];
  let i = 0;
  while (i + 4 <= payload.length) {
    const tag = payload.slice(i, i + 2);
    const lenStr = payload.slice(i + 2, i + 4);
    const len = parseInt(lenStr, 10);
    if (Number.isNaN(len) || i + 4 + len > payload.length) {
      throw new Error(`Invalid EMVCo TLV at offset ${i} (tag=${tag}, len=${lenStr})`);
    }
    const value = payload.slice(i + 4, i + 4 + len);
    tags.push({ tag, value });
    i += 4 + len;
  }
  if (i !== payload.length) {
    throw new Error(`Trailing bytes in EMVCo QRIS payload at offset ${i}`);
  }
  return tags;
}

export function serializeTLV(tags: TLVTag[]): string {
  return tags
    .map(({ tag, value }) => `${tag}${value.length.toString().padStart(2, "0")}${value}`)
    .join("");
}

export interface DynamicQrisOptions {
  /** Tag 62.01 — Bill Number / Invoice ID (max 25 chars per EMVCo) */
  invoice?: string;
  /** Tag 62.50 — Transaction Reference (per GoBiz qris_qr_data_rule.json) */
  tref?: string;
}

/**
 * Generate a unique nominal amount by adding a random suffix (1..maxOffset)
 * to differentiate concurrent dynamic QRIS transactions without a custom order_id.
 */
export function generateUniqueAmount(baseAmount: number, maxOffset = 99): number {
  if (!Number.isFinite(baseAmount) || baseAmount <= 0) {
    throw new Error("Nominal QRIS harus > 0");
  }
  const bound = Math.max(1, Math.min(999, Math.floor(maxOffset)));
  const offset = Math.floor(Math.random() * bound) + 1;
  return Math.round(baseAmount) + offset;
}

/**
 * Convert a static merchant QRIS string (aspi_qr_string) into a dynamic QRIS
 * with Tag 01 = "12", Tag 54 = amount, optional Tag 62 subtags (01=invoice, 50=tref),
 * and recomputed Tag 63 CRC16-CCITT.
 */
export function makeDynamicQris(
  staticQris: string,
  amount: number,
  opts?: DynamicQrisOptions,
): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Nominal QRIS harus > 0");
  }
  const clean = staticQris.trim();
  const parsed = parseTLV(clean).filter((t) => t.tag !== "63" && t.tag !== "54");

  // Set Point of Initiation Method (Tag 01) -> "12" (dynamic)
  const tag01 = parsed.find((t) => t.tag === "01");
  if (tag01) {
    tag01.value = "12";
  } else {
    parsed.splice(1, 0, { tag: "01", value: "12" });
  }

  // Insert Tag 54 (Transaction Amount) before Tag 58 (Country Code) in numeric tag order
  const amountStr = String(Math.round(amount));
  const amountTag: TLVTag = { tag: "54", value: amountStr };
  const insertIdx = parsed.findIndex((t) => parseInt(t.tag, 10) > 54);
  if (insertIdx === -1) {
    parsed.push(amountTag);
  } else {
    parsed.splice(insertIdx, 0, amountTag);
  }

  // Optional Tag 62 (Additional Data Field Template):
  //   01 = Bill Number / Invoice (EMVCo standard)
  //   07 = Terminal Label (preserved from static QRIS, e.g. "A01")
  //   50 = tref (GoBiz qris_qr_data_rule.json)
  if (opts?.invoice || opts?.tref) {
    const existing62 = parsed.find((t) => t.tag === "62");
    let subtags: TLVTag[] = [];
    if (existing62?.value) {
      try {
        subtags = parseTLV(existing62.value);
      } catch {
        subtags = [];
      }
    }
    const upsertSubtag = (subtag: string, rawVal: string) => {
      const val = rawVal.trim().slice(0, 25);
      if (!val) return;
      subtags = subtags.filter((s) => s.tag !== subtag);
      subtags.push({ tag: subtag, value: val });
    };
    if (opts.invoice) upsertSubtag("01", opts.invoice);
    if (opts.tref) upsertSubtag("50", opts.tref);
    subtags.sort((a, b) => parseInt(a.tag, 10) - parseInt(b.tag, 10));
    const serialized62 = serializeTLV(subtags);

    if (existing62) {
      existing62.value = serialized62;
    } else {
      const idx62 = parsed.findIndex((t) => parseInt(t.tag, 10) > 62);
      const tag62: TLVTag = { tag: "62", value: serialized62 };
      if (idx62 === -1) parsed.push(tag62);
      else parsed.splice(idx62, 0, tag62);
    }
  }

  const bodyWithoutCrc = serializeTLV(parsed) + "6304";
  const crc = crc16ccitt(bodyWithoutCrc);
  return bodyWithoutCrc + crc;
}

export function parseQrisInfo(qris: string) {
  const tags = parseTLV(qris.trim());
  const find = (tag: string) => tags.find((t) => t.tag === tag)?.value;
  const crcTag = find("63");
  const bodyForCrc = qris.trim().slice(0, -4);
  const expectedCrc = crc16ccitt(bodyForCrc);

  let tag51Subs: TLVTag[] = [];
  let tag62Subs: TLVTag[] = [];
  try {
    const t51 = find("51");
    if (t51) tag51Subs = parseTLV(t51);
  } catch {
    // ignore malformed subtags
  }
  try {
    const t62 = find("62");
    if (t62) tag62Subs = parseTLV(t62);
  } catch {
    // ignore malformed subtags
  }

  return {
    type: find("01") === "12" ? "dynamic" : "static",
    merchantName: find("59") ?? "-",
    merchantCity: find("60") ?? "-",
    countryCode: find("58") ?? "-",
    amount: find("54") ? Number(find("54")) : undefined,
    nmid: tag51Subs.find((s) => s.tag === "02")?.value,
    invoice: tag62Subs.find((s) => s.tag === "01")?.value,
    terminalLabel: tag62Subs.find((s) => s.tag === "07")?.value,
    tref: tag62Subs.find((s) => s.tag === "50")?.value,
    crcValid: crcTag === expectedCrc,
  };
}
