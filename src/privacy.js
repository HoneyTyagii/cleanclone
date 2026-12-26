// Shared by the scanner at publication and by the offline report reader.
export function publicText(value) {
  const controls =
    /[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g
  // Test both interpretations so controls cannot hide a prefix or its separator.
  const separated = value.replace(controls, ' ')
  value = value.replace(controls, '')
  const sensitive =
    /-----BEGIN|gh[pousr]_|github_pat_|AKIA[A-Z0-9]{16}|sk-[\w-]{12}|bearer\s|(?:secret|password|token|api[_-]?key|authorization)\s*["']?\s*[:=]|:\/\/|(?:^|[\s(\[{"'=:,])(?:[A-Za-z]:[\\/]|\\\\|\/(?!health$))|\b[A-Z][A-Z_0-9]*=[^\s]/i
  if (sensitive.test(value) || sensitive.test(separated)) return '[redacted]'
  return value
}
