import { login, logout } from "../auth/actions";

export async function loginFunc() {
  const redirectUrl = await login();

  if (redirectUrl) {
    // Ensure sessionStorage/window access only happens client-side
    if (typeof window !== "undefined") {
      localStorage.setItem("redirectUrl", window.location.href);
      // Redirect should only happen client-side
      window.location.href = redirectUrl;
    }
    // Note: If loginFunc could be called server-side, this redirect logic needs rethinking.
  }
}
export async function logoutFunc() {
  try {
    await logout();
  } catch (e) {
    if (e instanceof Response) {
      const location = e.headers.get("Location");
      if (location) {
        window.location.href = location;
        return;
      }
    }
  }
  // Fallback redirect
  window.location.href = "/";
}
