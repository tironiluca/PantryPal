// The built JavaScript is public. Refuse privileged or placeholder API keys.
const url = process.env.SUPABASE_URL ?? '';
const key = process.env.SUPABASE_ANON_KEY ?? '';

if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) ||
    /placeholder|your-project/i.test(url)) {
  console.error('Set PROD_SUPABASE_URL to the production Supabase project HTTPS URL.');
  process.exit(1);
}

function isPublishable(value) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(value)) return true;
  try {
    const parts = value.split('.');
    return parts.length === 3 &&
      JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role === 'anon';
  } catch {
    return false;
  }
}

if (!isPublishable(key)) {
  console.error('Set PROD_SUPABASE_ANON_KEY to a Supabase publishable or legacy anon key, never a service-role or secret key.');
  process.exit(1);
}
