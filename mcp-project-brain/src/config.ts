export interface BrainConfig {
  baseUrl: URL;
  allowedHosts: string[];
  timeoutMs: number;
}

const DEFAULT_BASE_URL = "http://127.0.0.1:8000";
const DEFAULT_ALLOWED_HOSTS = "127.0.0.1,localhost,rag-engine";
const DEFAULT_TIMEOUT_MS = 5000;

/** Le a configuracao do ambiente; qualquer valor invalido derruba a inicializacao (anti-SSRF). */
export function loadConfig(env: Record<string, string | undefined> = process.env): BrainConfig {
  const rawUrl = env.PROJECT_BRAIN_BASE_URL || DEFAULT_BASE_URL;
  let baseUrl: URL;
  try {
    baseUrl = new URL(rawUrl);
  } catch {
    throw new Error("PROJECT_BRAIN_BASE_URL invalida: nao e uma URL.");
  }
  if (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") {
    throw new Error("PROJECT_BRAIN_BASE_URL invalida: somente http: ou https: sao permitidos.");
  }
  if (baseUrl.username || baseUrl.password) {
    throw new Error("PROJECT_BRAIN_BASE_URL invalida: credenciais na URL nao sao permitidas.");
  }
  const allowedHosts = (env.PROJECT_BRAIN_ALLOWED_HOSTS || DEFAULT_ALLOWED_HOSTS)
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (!allowedHosts.includes(baseUrl.hostname.toLowerCase())) {
    throw new Error(
      `Host "${baseUrl.hostname}" fora da allowlist PROJECT_BRAIN_ALLOWED_HOSTS.`,
    );
  }
  const timeoutMs = Number(env.PROJECT_BRAIN_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) {
    throw new Error("PROJECT_BRAIN_TIMEOUT_MS invalido: use um inteiro entre 1 e 60000.");
  }
  return { baseUrl, allowedHosts, timeoutMs };
}
