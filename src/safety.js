// Safety layer: runs BEFORE any model call. Deterministic on purpose.

const EMERGENCY = [
  /severe pain/i,
  /unbearable pain/i,
  /bleeding (a lot|heavily|badly|won'?t stop|that won'?t stop)/i,
  /can'?t breathe|trouble breathing|difficulty breathing|hard to breathe/i,
  /swell(ing|en) (in|of|on)? ?(my |the )?(face|throat|neck|tongue)/i,
  /(face|throat|tongue|neck) (is|are|has|got)? ?(swollen|swelling)/i,
  /chest pain/i,
  /faint(ed|ing)|unconscious|knocked out/i,
  /allergic reaction/i,
  /suicid|kill myself|want to die|end my life/i,
];

const CLINICAL = [
  /\b(dosage|dose)\b/i,
  /how (many|much) (pills|tablets|mg)/i,
  /should i take/i,
  /can i take .* (with|and)/i,
  /is it safe to (take|use|eat|drink)/i,
  /\bdiagnos(e|is)\b/i,
  /what('?s| is) wrong with/i,
  /do i have (an? )?(infection|cavity|cancer|abscess)/i,
];

export function detectEmergency(text, tenant = {}) {
  const extra = (tenant.extraEmergencyPatterns || []).map((p) => new RegExp(p, 'i'));
  return [...EMERGENCY, ...extra].some((re) => re.test(text));
}

export function detectClinicalQuestion(text) {
  return CLINICAL.some((re) => re.test(text));
}
