#!/usr/bin/env bash
# Testes de scripts/smoke.sh contra um orquestrador falso em Python (sem rede externa).
# Rode dentro de python:3.12-alpine com bash e curl (veja README), nao no host.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SMOKE="$ROOT/scripts/smoke.sh"
TMP="$(mktemp -d)"
FAKE_PID=""
fails=0

cleanup() {
  if [[ -n "$FAKE_PID" ]]; then kill "$FAKE_PID" 2>/dev/null || true; fi
  rm -rf "$TMP"
}
trap cleanup EXIT

# $1 = health, $2 = POST valido, $3 = POST invalido, $4 = GET run, $5 = workers
start_fake() {
  if [[ -n "$FAKE_PID" ]]; then kill "$FAKE_PID" 2>/dev/null || true; fi
  rm -f "$TMP/port"
  python3 - "$1" "$2" "$3" "$4" "$5" "$TMP/port" <<'PY' &
import http.server, json, sys
health, post_ok, post_bad, get_run, workers = (int(x) for x in sys.argv[1:6]); port_file = sys.argv[6]
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        if self.path == "/healthz": self._send(health, {"status": "ok"})
        elif self.path.startswith("/api/v1/runs/"): self._send(get_run, {"id": "r1", "stages": []})
        elif self.path == "/api/v1/workers": self._send(workers, {"workers": []})
        else: self._send(404, {})
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode()
        if "docs/specs/" in body: self._send(post_ok, {"id": "r1", "status": "QUEUED"})
        else: self._send(post_bad, {"code": "VALIDATION_ERROR"})
s = http.server.HTTPServer(("127.0.0.1", 0), H)
open(port_file, "w").write(str(s.server_port)); s.serve_forever()
PY
  FAKE_PID=$!
  for _ in $(seq 50); do [[ -s "$TMP/port" ]] && break; sleep 0.1; done
  PORT="$(cat "$TMP/port")"
}

expect() { # nome, esperado, comando...
  local name="$1" want="$2"; shift 2
  local got=0; "$@" >"$TMP/out" 2>&1 || got=$?
  if [[ "$got" == "$want" ]]; then echo "ok   - $name"; else echo "FAIL - $name (esperado $want, obtido $got)"; fails=$((fails+1)); fi
}

start_fake 200 201 400 200 200
expect "passa quando tudo responde como esperado" 0 bash "$SMOKE" "http://127.0.0.1:$PORT"
start_fake 503 201 400 200 200
expect "falha quando o health esta fora" 1 bash "$SMOKE" "http://127.0.0.1:$PORT"
start_fake 200 500 400 200 200
expect "falha quando criar run nao devolve 201" 1 bash "$SMOKE" "http://127.0.0.1:$PORT"
start_fake 200 201 201 200 200
expect "falha quando spec invalida nao e rejeitada" 1 bash "$SMOKE" "http://127.0.0.1:$PORT"
start_fake 200 201 400 404 200
expect "falha quando o run criado nao e legivel" 1 bash "$SMOKE" "http://127.0.0.1:$PORT"
start_fake 200 201 400 200 500
expect "falha quando /workers esta fora" 1 bash "$SMOKE" "http://127.0.0.1:$PORT"
expect "--dry-run nao faz requisicoes" 0 bash "$SMOKE" --dry-run "http://127.0.0.1:1"
expect "recusa URL que nao e http" 2 bash "$SMOKE" "file:///etc/passwd"
expect "rejeita argumento extra" 2 bash "$SMOKE" "http://127.0.0.1:1" extra

if [[ "$fails" == 0 ]]; then echo "todos os testes passaram"; else echo "$fails falha(s)"; exit 1; fi
