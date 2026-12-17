import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("usa os padroes quando o ambiente esta vazio", () => {
    const cfg = loadConfig({});
    expect(cfg.baseUrl.href).toBe("http://127.0.0.1:8000/");
    expect(cfg.allowedHosts).toEqual(["127.0.0.1", "localhost", "rag-engine"]);
    expect(cfg.timeoutMs).toBe(5000);
  });

  it("aceita host customizado presente na allowlist", () => {
    const cfg = loadConfig({
      PROJECT_BRAIN_BASE_URL: "https://Brain.Example.com:9000",
      PROJECT_BRAIN_ALLOWED_HOSTS: " brain.example.com , other ",
      PROJECT_BRAIN_TIMEOUT_MS: "250",
    });
    expect(cfg.baseUrl.hostname).toBe("brain.example.com");
    expect(cfg.timeoutMs).toBe(250);
  });

  it.each([
    ["host fora da allowlist", { PROJECT_BRAIN_BASE_URL: "http://169.254.169.254" }, /allowlist/],
    ["metadata via nome", { PROJECT_BRAIN_BASE_URL: "http://metadata.google.internal" }, /allowlist/],
    ["protocolo file:", { PROJECT_BRAIN_BASE_URL: "file:///etc/passwd" }, /http:/],
    ["protocolo ftp:", { PROJECT_BRAIN_BASE_URL: "ftp://localhost" }, /http:/],
    ["URL invalida", { PROJECT_BRAIN_BASE_URL: "nao-e-url" }, /nao e uma URL/],
    ["credenciais na URL", { PROJECT_BRAIN_BASE_URL: "http://u:p@localhost:8000" }, /credenciais/],
    ["timeout nao numerico", { PROJECT_BRAIN_TIMEOUT_MS: "abc" }, /TIMEOUT/],
    ["timeout zero", { PROJECT_BRAIN_TIMEOUT_MS: "0" }, /TIMEOUT/],
    ["timeout acima do maximo", { PROJECT_BRAIN_TIMEOUT_MS: "60001" }, /TIMEOUT/],
  ])("rejeita na inicializacao: %s", (_label, env, message) => {
    expect(() => loadConfig(env)).toThrow(message);
  });

  it("nao confunde subdominio com host permitido", () => {
    expect(() =>
      loadConfig({ PROJECT_BRAIN_BASE_URL: "http://localhost.evil.com" }),
    ).toThrow(/allowlist/);
  });
});
