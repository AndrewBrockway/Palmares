/**
 * Registers the Strava webhook subscription for this app. Run once per environment,
 * after the app is deployed (Strava calls the callback URL to validate it).
 *
 *   APP_URL=https://your-domain STRAVA_CLIENT_ID=... STRAVA_CLIENT_SECRET=... \
 *   STRAVA_WEBHOOK_VERIFY_TOKEN=... npm run strava:subscribe
 */
const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is required`);
  return v;
};

async function main() {
  const body = new URLSearchParams({
    client_id: need("STRAVA_CLIENT_ID"),
    client_secret: need("STRAVA_CLIENT_SECRET"),
    callback_url: `${need("APP_URL")}/api/strava/webhook`,
    verify_token: need("STRAVA_WEBHOOK_VERIFY_TOKEN"),
  });
  const res = await fetch("https://www.strava.com/api/v3/push_subscriptions", { method: "POST", body });
  const text = await res.text();
  console.log(res.status, text);
  if (res.ok) console.log("Set STRAVA_WEBHOOK_SUBSCRIPTION_ID to the id above, then redeploy.");
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
