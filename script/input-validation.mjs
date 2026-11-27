export function isPlaceholder(value) {
  return typeof value === 'string' && (value.startsWith('replace-with-') || value === 'your-naukri-email@example.com');
}
