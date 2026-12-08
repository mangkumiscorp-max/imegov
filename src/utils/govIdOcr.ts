import { createWorker, PSM, Worker } from 'tesseract.js';
import { RankId } from '../types/hr';

export interface GovIdOcrResult {
  nip: string;
  firstName?: string;
  lastName?: string;
  fullName: string;
  rankTitle: string;
  departmentName: string;
  dob?: string;
  sex?: string;
  rawText: string;
  confidence: string;
  source?: 'gemini' | 'tesseract';
}

export function mapPositionToRankId(positionText: string): RankId {
  const norm = positionText.trim().toLowerCase();
  if (!norm) return 'intern';
  if (norm.includes('inspector general') && norm.includes('deputy')) return 'deputy_inspector_general';
  if (norm.includes('inspector general')) return 'inspector_general';
  if (norm.includes('vice president')) return 'vice_president';
  if (norm.includes('president')) return 'president';
  if (norm.includes('executive secretary') && norm.includes('deputy')) return 'deputy_executive_secretary';
  if (norm.includes('executive secretary')) return 'executive_secretary';
  if (norm.includes('director') && norm.includes('hr')) return 'director_hr';
  if (norm.includes('deputy') && norm.includes('hr')) return 'deputy_hr';
  if (norm.includes('head of ministry') || norm === 'hom') return 'head_of_ministry';
  if (norm.includes('deputy of ministry')) return 'deputy_of_ministry';
  if (norm.includes('secretary')) return 'secretary_department';
  if (norm.includes('chief')) return 'chief_executive';
  if (norm.includes('senior')) return 'senior_staff';
  if (norm.includes('staff')) return 'staff_office';
  return 'intern';
}

const IGNORED_ID_WORDS = new Set([
  'LAST',
  'NAME',
  'FIRST',
  'DOB',
  'SEX',
  'MALE',
  'FEMALE',
  'POSITION',
  'STAFF',
  'INTERN',
  'SENIOR',
  'CHIEF',
  'CITIZEN',
  'CITIZENID',
  'SAN',
  'ANDREAS',
  'GOVERNMENT',
  'NONE',
  'TIDAK',
  'TERBACA',
  'DATE',
  'BIRTH',
  'GENDER',
]);

export function toTitleCase(str: string): string {
  return str
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function cleanNipValue(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/^(CITIZEN[ \t]*ID|CITIZENID|NIP|CID|STATE[ \t]*ID|ID[ \t]*NO|ID)\s*[:=\-]?\s*/i, '')
    .replace(/[^A-Z0-9-]/g, '');
}

export function extractNipFromRawText(rawText: string): string {
  if (!rawText) return '';

  // 1. Same-line labeled value (e.g., "CITIZEN ID    ETVWV64O")
  const labeledSameLineMatch = rawText.match(
    /(?:C[I1l]T[I1l]ZEN[ \t]*[I1l]D|CITIZENID|NIP|NO\.?[ \t]*PEGAWAI|STATE[ \t]*ID|ID[ \t]*NUMBER|ID[ \t]*NO|CID)[ \t]*[:=\-|]*[ \t]+([A-Z0-9][A-Z0-9 \t-]{2,28})/i
  );
  if (labeledSameLineMatch?.[1]) {
    const candidate = labeledSameLineMatch[1].toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (candidate.length >= 3 && !IGNORED_ID_WORDS.has(candidate)) {
      return candidate;
    }
  }

  // 2. SA-GOV-* official NIP format
  const sagovMatch = rawText.match(/\b(SA-GOV-[A-Z0-9-]+)\b/i);
  if (sagovMatch?.[1]) {
    return sagovMatch[1].toUpperCase().replace(/[^A-Z0-9-]/g, '');
  }

  // 3. Alphanumeric token containing both letter and digit (e.g., ETVWV64O), ignoring YYYY-MM-DD
  const tokens = rawText.toUpperCase().split(/[^A-Z0-9-]+/);
  for (const token of tokens) {
    if (
      token.length >= 6 &&
      token.length <= 16 &&
      /[A-Z]/.test(token) &&
      /\d/.test(token) &&
      !/^\d{4}-\d{2}-\d{2}$/.test(token) &&
      !/^\d+$/.test(token) &&
      !IGNORED_ID_WORDS.has(token)
    ) {
      return token;
    }
  }

  // 4. Value on the line immediately after CITIZEN ID if columns got split vertically
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    if (/(?:C[I1l]T[I1l]ZEN[ \t]*[I1l]D|CITIZENID|NIP)/i.test(lines[i])) {
      const next = (lines[i + 1] || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
      if (next.length >= 5 && next.length <= 20 && !IGNORED_ID_WORDS.has(next)) {
        return next;
      }
    }
  }

  return '';
}

export function parseSanAndreasIdText(rawText: string): Omit<GovIdOcrResult, 'confidence' | 'source'> {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  let lastName = '';
  let firstName = '';
  let dob = '';
  let sex = '';
  let rankTitle = '';
  let nip = '';
  const departmentName = '';

  const extractAfterLabel = (line: string, labelPattern: RegExp): string => {
    const match = line.match(labelPattern);
    if (!match) return '';
    return match[1]?.trim() || '';
  };

  for (const line of lines) {
    if (!lastName) {
      const val = extractAfterLabel(line, /(?:LAST\s*NAME|SURNAME)\s*[:=\-|]?\s+(.+)$/i);
      if (val && !/^(FIRST|NAME|DOB|SEX|POSITION|CITIZEN)/i.test(val)) {
        lastName = val.replace(/[^a-zA-Z\s.'-]/g, '').trim();
      }
    }
    if (!firstName) {
      const val = extractAfterLabel(line, /(?:FIRST\s*NAME|GIVEN\s*NAME)\s*[:=\-|]?\s+(.+)$/i);
      if (val && !/^(LAST|NAME|DOB|SEX|POSITION|CITIZEN)/i.test(val)) {
        firstName = val.replace(/[^a-zA-Z\s.'-]/g, '').trim();
      }
    }
    if (!dob) {
      const dobMatch = line.match(/\b(\d{4}[-/]\d{2}[-/]\d{2}|\d{2}[-/]\d{2}[-/]\d{4})\b/);
      if (dobMatch?.[1]) {
        dob = dobMatch[1];
      }
    }
    if (!sex) {
      const sexMatch = line.match(/\b(MALE|FEMALE|LAKI-LAKI|PEREMPUAN)\b/i);
      if (sexMatch?.[1]) {
        sex = sexMatch[1].toUpperCase();
      }
    }
    if (!rankTitle) {
      const posVal = extractAfterLabel(line, /(?:POS[I1l]T[I1l]ON|JABATAN|RANK)\s*[:=\-|]?\s+(.+)$/i);
      if (posVal && !/^(CITIZEN|ID|DOB|SEX)/i.test(posVal)) {
        rankTitle = posVal.replace(/[^a-zA-Z0-9\s-]/g, '').trim();
      } else {
        const knownPosMatch = line.match(
          /\b(INSPECTOR GENERAL|DEPUTY INSPECTOR GENERAL|VICE PRESIDENT|PRESIDENT|EXECUTIVE SECRETARY|DIRECTOR OF HR|DEPUTY OF HR|HEAD OF MINISTRY|DEPUTY OF MINISTRY|SECRETARY OF DEPARTMENT|CHIEF EXECUTIVE|SENIOR STAFF|STAFF|INTERN)\b/i
        );
        if (knownPosMatch?.[1]) {
          rankTitle = knownPosMatch[1].toUpperCase();
        }
      }
    }
    if (!nip) {
      const cidVal = extractAfterLabel(
        line,
        /(?:C[I1l]T[I1l]ZEN\s*[I1l]D|CITIZENID|NIP|STATE\s*ID|CID)\s*[:=\-|]?\s+([A-Z0-9][A-Z0-9 \t-]{2,28})$/i
      );
      if (cidVal) {
        const cleaned = cidVal.toUpperCase().replace(/[^A-Z0-9-]/g, '');
        if (cleaned.length >= 3 && !IGNORED_ID_WORDS.has(cleaned)) {
          nip = cleaned;
        }
      }
    }
  }

  if (!nip) {
    nip = extractNipFromRawText(rawText);
  }

  // Fallback for split-column layout if LAST NAME / FIRST NAME didn't stay on same line
  if (!firstName && !lastName) {
    const cleanValueLines = lines.filter(
      (l) =>
        !/SAN ANDREAS|GOVERNMENT|LAST\s*NAME|FIRST\s*NAME|\bDOB\b|\bSEX\b|POSITION|CITIZEN\s*ID/i.test(
          l
        ) &&
        !/\d{4}[-/]\d{2}[-/]\d{2}/.test(l) &&
        !/^(MALE|FEMALE)$/i.test(l) &&
        (!nip || l.toUpperCase().replace(/[^A-Z0-9-]/g, '') !== nip) &&
        /^[A-Za-z\s.'-]{2,40}$/.test(l)
    );
    if (cleanValueLines.length >= 2) {
      lastName = cleanValueLines[0];
      firstName = cleanValueLines[1];
    } else if (cleanValueLines.length === 1) {
      firstName = cleanValueLines[0];
    }
  }

  const fullName =
    firstName || lastName
      ? toTitleCase(`${firstName} ${lastName}`.trim())
      : '';

  return {
    nip,
    firstName: firstName ? toTitleCase(firstName) : '',
    lastName: lastName ? toTitleCase(lastName) : '',
    fullName,
    rankTitle,
    departmentName,
    dob,
    sex,
    rawText,
  };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar kartu ID untuk pemindaian OCR.'));
    img.src = src;
  });
}

function buildPreprocessedCanvasDataUrl(
  img: HTMLImageElement,
  options: {
    cropXRatio: number;
    cropYRatio: number;
    cropWRatio: number;
    cropHRatio: number;
    targetWidth: number;
  }
): string {
  const srcX = Math.max(0, Math.floor(img.naturalWidth * options.cropXRatio));
  const srcY = Math.max(0, Math.floor(img.naturalHeight * options.cropYRatio));
  const srcW = Math.max(1, Math.floor(img.naturalWidth * options.cropWRatio));
  const srcH = Math.max(1, Math.floor(img.naturalHeight * options.cropHRatio));

  const scale = Math.max(1.5, Math.min(4, options.targetWidth / srcW));
  const dstW = Math.round(srcW * scale);
  const dstH = Math.round(srcH * scale);

  const canvas = document.createElement('canvas');
  canvas.width = dstW;
  canvas.height = dstH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, dstW, dstH);

  const imageData = ctx.getImageData(0, 0, dstW, dstH);
  const data = imageData.data;
  const pixelCount = dstW * dstH;

  let lumSum = 0;
  for (let i = 0; i < data.length; i += 4) {
    lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const avgLum = lumSum / Math.max(1, pixelCount);
  const isDarkCard = avgLum < 135;

  if (isDarkCard) {
    // San Andreas Government card: dark navy background + subtle watermark vs bright gold/white text
    // Smooth high-contrast ramp removes watermark and renders crisp black text on pure white
    const lowCut = Math.min(135, Math.max(85, avgLum + 42));
    const highCut = Math.min(220, lowCut + 65);
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      let val = 255;
      if (lum >= highCut) {
        val = 0;
      } else if (lum > lowCut) {
        const t = (lum - lowCut) / (highCut - lowCut);
        val = Math.round(255 * (1 - t));
      }
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = 255;
    }
  } else {
    // Light background card: contrast-boost grayscale
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const stretched = Math.max(0, Math.min(255, Math.round(((lum - 60) / 145) * 255)));
      data[i] = stretched;
      data[i + 1] = stretched;
      data[i + 2] = stretched;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

let sharedWorkerPromise: Promise<Worker> | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = (async () => {
      const worker = await createWorker('eng');
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        preserve_interword_spaces: '1',
      });
      return worker;
    })().catch((err) => {
      sharedWorkerPromise = null;
      throw err;
    });
  }
  return sharedWorkerPromise;
}

export async function runLocalTesseractGovIdOcr(dataUrl: string): Promise<GovIdOcrResult> {
  const img = await loadImageElement(dataUrl);
  const worker = await getOcrWorker();

  // Pass 1: Cropped right-hand data block (strips portrait, top seal, bottom signature)
  const regionDataUrl = buildPreprocessedCanvasDataUrl(img, {
    cropXRatio: 0.24,
    cropYRatio: 0.17,
    cropWRatio: 0.74,
    cropHRatio: 0.68,
    targetWidth: 1600,
  });

  const firstRes = await worker.recognize(regionDataUrl || dataUrl);
  const firstParsed = parseSanAndreasIdText(firstRes.data.text || '');

  if (firstParsed.nip.length >= 3 && firstParsed.fullName.length >= 2) {
    return {
      ...firstParsed,
      confidence: 'tinggi (OCR Lokal)',
      source: 'tesseract',
    };
  }

  // Pass 2: Full card preprocessed (covers rotated/angled camera photos or alternate card crops)
  const fullDataUrl = buildPreprocessedCanvasDataUrl(img, {
    cropXRatio: 0,
    cropYRatio: 0,
    cropWRatio: 1,
    cropHRatio: 1,
    targetWidth: 1800,
  });
  const secondRes = await worker.recognize(fullDataUrl || dataUrl);
  const combinedRaw = [firstRes.data.text || '', secondRes.data.text || ''].filter(Boolean).join('\n');
  const secondParsed = parseSanAndreasIdText(secondRes.data.text || '');

  const bestNip =
    (firstParsed.nip.length >= 3 ? firstParsed.nip : '') ||
    (secondParsed.nip.length >= 3 ? secondParsed.nip : '') ||
    extractNipFromRawText(combinedRaw);
  const bestFullName = firstParsed.fullName || secondParsed.fullName;
  const bestRank = firstParsed.rankTitle || secondParsed.rankTitle;

  return {
    nip: bestNip,
    firstName: firstParsed.firstName || secondParsed.firstName,
    lastName: firstParsed.lastName || secondParsed.lastName,
    fullName: bestFullName,
    rankTitle: bestRank,
    departmentName: firstParsed.departmentName || secondParsed.departmentName,
    dob: firstParsed.dob || secondParsed.dob,
    sex: firstParsed.sex || secondParsed.sex,
    rawText: combinedRaw,
    confidence: bestNip && bestFullName ? 'tinggi (OCR Lokal)' : bestNip || bestFullName ? 'sedang (OCR Lokal)' : 'rendah',
    source: 'tesseract',
  };
}

export async function extractGovIdData(
  dataUrl: string,
  mimeType: string
): Promise<GovIdOcrResult> {
  let serverResult: GovIdOcrResult | null = null;

  // 1. Try backend Gemini OCR endpoint if available and configured
  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 14000);
    const res = await fetch('/api/ocr-gov-id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);

    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const json = (await res.json()) as Partial<GovIdOcrResult>;
      let cleanNip = cleanNipValue(json.nip || '');
      if (cleanNip.length < 3 && json.rawText) {
        cleanNip = extractNipFromRawText(json.rawText);
      }
      const cleanName = (json.fullName || '').trim() ||
        (json.firstName || json.lastName
          ? toTitleCase(`${json.firstName || ''} ${json.lastName || ''}`)
          : '');
      serverResult = {
        nip: cleanNip,
        firstName: json.firstName || '',
        lastName: json.lastName || '',
        fullName: cleanName,
        rankTitle: (json.rankTitle || '').trim(),
        departmentName: (json.departmentName || '').trim(),
        dob: json.dob || '',
        sex: json.sex || '',
        rawText: json.rawText || '',
        confidence: json.confidence || 'tinggi',
        source: 'gemini',
      };
      if (serverResult.nip.length >= 3 && serverResult.fullName.length >= 2) {
        return serverResult;
      }
    }
  } catch {
    // Fallback cleanly to client-side OCR (works on static Netlify & when GEMINI_API_KEY is unset)
  }

  // 2. Run local Canvas-preprocessed Tesseract OCR (works offline/Netlify/without API key)
  const localResult = await runLocalTesseractGovIdOcr(dataUrl);

  if (serverResult) {
    return {
      nip: serverResult.nip.length >= 3 ? serverResult.nip : localResult.nip,
      firstName: serverResult.firstName || localResult.firstName,
      lastName: serverResult.lastName || localResult.lastName,
      fullName: serverResult.fullName.length >= 2 ? serverResult.fullName : localResult.fullName,
      rankTitle: serverResult.rankTitle || localResult.rankTitle,
      departmentName: serverResult.departmentName || localResult.departmentName,
      dob: serverResult.dob || localResult.dob,
      sex: serverResult.sex || localResult.sex,
      rawText: [serverResult.rawText, localResult.rawText].filter(Boolean).join('\n'),
      confidence: localResult.nip || serverResult.nip ? 'tinggi' : localResult.confidence,
      source: localResult.nip && !serverResult.nip ? 'tesseract' : 'gemini',
    };
  }

  return localResult;
}
