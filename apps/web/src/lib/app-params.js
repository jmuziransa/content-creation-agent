const isBrowser = typeof window !== "undefined";

const isClearAccessTokenRequested = () =>
  isBrowser && new URLSearchParams(window.location.search).get("clear_access_token") === "true";

const clearStoredAccessToken = () => {
  window.localStorage.removeItem("base44_access_token");
  window.localStorage.removeItem("token");
};

// Ported from the Base44 export. The platform params (VITE_BASE44_APP_ID,
// token in localStorage) do not exist in this deployment; the MFA helpers that
// consume appId() will surface "Invalid app ID" at runtime — those flows are
// on the hand-off list (no MFA backend).
export function getAppParams() {
  if (isClearAccessTokenRequested()) clearStoredAccessToken();
  return {
    appId: null,
    token: null,
    functionsVersion: null,
    appBaseUrl: null,
  };
}
