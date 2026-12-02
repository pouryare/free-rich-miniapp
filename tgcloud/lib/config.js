/**
 * Mini App address. `npx tgcloud push` prints it (https://app<app_id>.tgcloud.ai/);
 * paste it here after the first deploy so /start can open the Mini App.
 */
export const MINI_APP_URL = "https://app<app_id>.tgcloud.ai/";

export function miniAppUrlReady() {
  return /^https:\/\/app\d+\.tgcloud\.ai\/?$/.test(MINI_APP_URL);
}
