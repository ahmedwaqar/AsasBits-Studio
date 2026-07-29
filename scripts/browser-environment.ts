import { existsSync } from "node:fs";
import { join } from "node:path";

export function chromeCandidates(platform = process.platform, environment = process.env) {
  if (environment.CHROME_PATH) return [environment.CHROME_PATH];
  if (platform === "darwin") {
    return [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"
    ];
  }
  if (platform === "win32") {
    return [
      environment.PROGRAMFILES && join(environment.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
      environment["PROGRAMFILES(X86)"] && join(environment["PROGRAMFILES(X86)"], "Google", "Chrome", "Application", "chrome.exe"),
      environment.LOCALAPPDATA && join(environment.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe")
    ].filter(Boolean) as string[];
  }
  return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
}

export function resolveChromePath(platform = process.platform, environment = process.env, exists = existsSync) {
  return chromeCandidates(platform, environment).find(candidate => exists(candidate)) || "";
}

export function resolveChromeDebugPort(environment = process.env) {
  if (environment.CHROME_DEBUG_PORT) {
    const requested = Number(environment.CHROME_DEBUG_PORT);
    if (!Number.isInteger(requested) || requested < 1024 || requested > 65535) {
      throw new Error("CHROME_DEBUG_PORT must be an integer between 1024 and 65535.");
    }
    return requested;
  }
  return 10000 + crypto.getRandomValues(new Uint16Array(1))[0] % 40000;
}
