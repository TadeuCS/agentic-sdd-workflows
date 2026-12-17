"""Testes de integracao entre pacotes (BDD): coerencia de scripts, Dockerfiles, portas, Sonar e MCP.

Uso (em container, sem Python no host):
    pip install pyyaml && python -m unittest discover -s tests -p 'test_*.py' -v
Nomes de metodo em en-US; descricoes (docstrings) em pt-BR.
"""
import json
import pathlib
import re
import unittest

import yaml

ROOT = pathlib.Path(__file__).resolve().parents[1]
PACKAGES = ["orchestrator", "mcp-project-brain", "console", "worker", "lambda/github-webhook"]
IMAGES = ["orchestrator", "worker", "console", "mcp-project-brain"]
CI_SCRIPTS = {"lint", "typecheck", "test:coverage", "build"}


def text(path):
    return (ROOT / path).read_text()


def pkg(path):
    return json.loads(text(f"{path}/package.json"))


class PackageScriptsTest(unittest.TestCase):
    def test_should_expose_every_script_the_ci_calls_in_each_package(self):
        """Cada pacote tem lint, typecheck, test:coverage e build (usados pelo CI)."""
        for p in PACKAGES:
            self.assertTrue(CI_SCRIPTS <= set(pkg(p)["scripts"]), f"{p} sem {CI_SCRIPTS - set(pkg(p)['scripts'])}")

    def test_should_call_only_existing_scripts_in_both_pipelines(self):
        """Todo 'npm run X' dos pipelines existe nos pacotes da matriz."""
        called = set(re.findall(r"npm run ([\w:-]+)", text(".gitlab-ci.yml") + text(".github/workflows/ci-cd.yml")))
        for p in PACKAGES:
            self.assertTrue(called <= set(pkg(p)["scripts"]), f"{p} sem {called - set(pkg(p)['scripts'])}")

    def test_should_commit_a_v3_lockfile_in_each_package(self):
        """Lockfile v3 (npm >= 7) versionado em cada pacote, como o 'npm ci' dos Dockerfiles exige."""
        for p in PACKAGES:
            self.assertEqual(3, json.loads(text(f"{p}/package-lock.json"))["lockfileVersion"], p)

    def test_should_emit_lcov_coverage_in_each_package(self):
        """Cada pacote gera coverage/lcov.info (Sonar e artefato do GitLab)."""
        for p in PACKAGES:
            cfg = text(f"{p}/vite.config.ts") if p == "console" else text(f"{p}/vitest.config.ts")
            self.assertRegex(cfg, r"""['"]lcov['"]""", p)


class DockerfileTest(unittest.TestCase):
    def test_should_copy_lockfile_manifest_tsconfigs_and_src_in_the_build_stage(self):
        """O estagio de build copia manifesto, lockfile, tsconfig e src que o 'npm run build' precisa."""
        for p in ["orchestrator", "worker", "mcp-project-brain"]:
            df = text(f"{p}/Dockerfile")
            self.assertIn("COPY package.json package-lock.json ./", df, p)
            self.assertIn("COPY tsconfig.json tsconfig.build.json ./", df, p)
            self.assertIn("COPY src ./src", df, p)
            self.assertTrue((ROOT / p / "tsconfig.build.json").exists(), p)

    def test_should_ship_json_modules_into_dist(self):
        """O JSON importado pelo codigo (schema do worker) e emitido no dist pelo tsconfig de build."""
        build = json.loads(text("worker/tsconfig.build.json"))
        self.assertIn("src/**/*.json", build["include"])
        self.assertTrue(json.loads(text("worker/tsconfig.json"))["compilerOptions"]["resolveJsonModule"])
        self.assertIn("with { type: 'json' }", text("worker/src/validate.ts"))

    def test_should_not_exclude_build_inputs_in_dockerignore(self):
        """O .dockerignore nao exclui src, tsconfig nem lockfile."""
        for p in IMAGES:
            ignored = text(f"{p}/.dockerignore").split()
            for needed in ("src", "package.json", "package-lock.json", "tsconfig.json", "tsconfig.build.json"):
                self.assertNotIn(needed, ignored, f"{p} ignora {needed}")

    def test_should_run_node_start_command_on_the_built_entrypoint(self):
        """O CMD das imagens Node aponta para dist/index.js, produzido pelo build."""
        for p in ["orchestrator", "worker", "mcp-project-brain"]:
            self.assertIn("dist/index.js", text(f"{p}/Dockerfile"))
            self.assertTrue((ROOT / p / "src/index.ts").exists(), p)


class PortsAndHealthTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.compose = yaml.safe_load(text("docker-compose.yml"))["services"]
        cls.env_example = text(".env.example")

    def test_should_agree_on_orchestrator_port_across_compose_dockerfile_and_deploy(self):
        """Porta 8080 do orquestrador: compose, Dockerfile, Service e Deployment."""
        self.assertEqual("8080", self.compose["orchestrator"]["environment"]["PORT"])
        self.assertIn("EXPOSE 8080", text("orchestrator/Dockerfile"))
        self.assertIn("http://127.0.0.1:8080/healthz", text("orchestrator/Dockerfile"))
        self.assertIn("port: 8080", text("deploy/orchestrator/service.yaml"))
        self.assertIn("containerPort: 8080", text("deploy/orchestrator/deployment.yaml"))

    def test_should_agree_on_worker_health_port_and_readyz(self):
        """Worker: HEALTH_PORT 8081 no compose, Dockerfile e deploy; healthcheck em /readyz; codigo serve /readyz."""
        env = self.compose["worker"]["environment"]
        self.assertEqual("8081", env["HEALTH_PORT"])
        self.assertIn("HEALTH_PORT=8081", text("worker/Dockerfile"))
        self.assertIn("http://127.0.0.1:8081/readyz", " ".join(self.compose["worker"]["healthcheck"]["test"]))
        self.assertIn("http://127.0.0.1:8081/readyz", text("worker/Dockerfile"))
        self.assertIn('value: "8081"', text("deploy/worker/deployment.yaml"))
        health = text("worker/src/health.ts")
        self.assertIn("/readyz", health)
        self.assertIn("/healthz", health)
        self.assertIn("HEALTH_PORT", text("worker/src/config.ts"))

    def test_should_point_console_proxy_to_the_orchestrator_service(self):
        """nginx faz proxy_pass para orchestrator:8080 (nome do servico do compose e do Service K8s)."""
        match = re.search(r"proxy_pass http://([\w-]+):(\d+);", text("console/nginx.conf"))
        self.assertIsNotNone(match)
        self.assertIn(match.group(1), self.compose)
        self.assertEqual("8080", match.group(2))
        self.assertEqual("orchestrator", yaml.safe_load(text("deploy/orchestrator/service.yaml"))["metadata"]["name"])

    def test_should_serve_healthz_from_the_console_on_the_compose_port(self):
        """O console serve /healthz em 8080 (container), o mesmo do healthcheck do compose e do Knative."""
        self.assertIn("listen 8080;", text("console/nginx.conf"))
        self.assertIn("location = /healthz", text("console/nginx.conf"))
        self.assertTrue(self.compose["console"]["ports"][0].endswith(":8080"))

    def test_should_use_orchestrator_env_vars_that_the_code_reads(self):
        """Variaveis do orquestrador no compose existem em config.ts/index.ts."""
        src = text("orchestrator/src/config.ts") + text("orchestrator/src/index.ts")
        for var in self.compose["orchestrator"]["environment"]:
            self.assertIn(var, src, var)

    def test_should_use_worker_env_vars_that_the_code_reads(self):
        """Variaveis do worker no compose existem em config.ts (as AWS_* sao lidas pelo SDK)."""
        src = text("worker/src/config.ts") + text("worker/src/index.ts")
        for var in self.compose["worker"]["environment"]:
            if not var.startswith("AWS_"):
                self.assertIn(var, src, var)

    def test_should_match_the_queue_name_between_localstack_init_and_worker(self):
        """A fila do worker no compose e a criada no init do LocalStack."""
        url = self.compose["worker"]["environment"]["SQS_QUEUE_URL"]
        queue = url.rsplit("/", 1)[1]
        self.assertEqual("sdd-run-requests", queue)
        self.assertIn(queue, text("localstack/init/ready.d/init-aws.sh"))
        self.assertIn(queue, text("deploy/worker/keda-scaledobject.yaml") if (ROOT / "deploy/worker/keda-scaledobject.yaml").exists() else text("deploy/worker/scaledobject.yaml"))


class McpRegistrationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cfg = json.loads(text(".mcp.json"))

    def test_should_register_project_brain_with_the_built_entrypoint(self):
        """O .mcp.json da raiz registra o mcp-project-brain apontando para o dist."""
        server = self.cfg["mcpServers"]["project-brain"]
        self.assertEqual("node", server["command"])
        self.assertEqual(["mcp-project-brain/dist/index.js"], server["args"])

    def test_should_set_host_allowlist_without_secrets(self):
        """Allowlist de hosts presente; nenhum token/segredo/credencial no arquivo."""
        env = self.cfg["mcpServers"]["project-brain"]["env"]
        self.assertEqual({"PROJECT_BRAIN_BASE_URL", "PROJECT_BRAIN_ALLOWED_HOSTS"}, set(env))
        allowed = env["PROJECT_BRAIN_ALLOWED_HOSTS"].split(",")
        self.assertIn(re.sub(r"^https?://([^:/]+).*", r"\1", env["PROJECT_BRAIN_BASE_URL"]), allowed)
        self.assertNotIn("*", allowed)
        self.assertNotRegex(text(".mcp.json"), r"(?i)token|secret|password|api[_-]?key|@")

    def test_should_use_the_same_env_names_as_the_mcp_config(self):
        """O .mcp.json usa as variaveis lidas por mcp-project-brain/src/config.ts."""
        config = text("mcp-project-brain/src/config.ts")
        for var in self.cfg["mcpServers"]["project-brain"]["env"]:
            self.assertIn(var, config, var)


class SonarTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.props = dict(
            line.split("=", 1) for line in text("sonar-project.properties").splitlines() if "=" in line and not line.startswith("#")
        )

    def test_should_keep_sources_and_tests_disjoint_and_existing(self):
        """sonar.sources e sonar.tests nao se sobrepoem e os diretorios existem."""
        sources = self.props["sonar.sources"].split(",")
        tests = self.props["sonar.tests"].split(",")
        self.assertFalse(set(sources) & set(tests))
        for d in sources + tests:
            self.assertTrue((ROOT / d).is_dir(), d)
            for other in sources if d in tests else tests:
                self.assertFalse(d.startswith(other + "/") or other.startswith(d + "/"), f"{d} x {other}")

    def test_should_cover_every_package_in_sources_and_tests(self):
        """Todo pacote tem src e tests declarados."""
        sources = self.props["sonar.sources"].split(",")
        tests = self.props["sonar.tests"].split(",")
        for p in PACKAGES:
            self.assertIn(f"{p}/src", sources)
            self.assertIn(f"{p}/tests", tests)

    def test_should_list_the_lcov_report_of_each_package(self):
        """sonar.javascript.lcov.reportPaths aponta para coverage/lcov.info de cada pacote."""
        paths = self.props["sonar.javascript.lcov.reportPaths"].split(",")
        self.assertEqual({f"{p}/coverage/lcov.info" for p in PACKAGES}, set(paths))


class WorkflowTest(unittest.TestCase):
    def test_should_not_use_constant_conditions_that_fail_the_actionlint_step(self):
        """Nenhum job usa 'if: false' constante (o proprio CI roda actionlint e acusaria if-cond)."""
        doc = yaml.safe_load(text(".github/workflows/ci-cd.yml"))
        for name, job in doc["jobs"].items():
            self.assertNotIn(job.get("if"), (False, "false"), name)

    def test_should_keep_rancher_deploy_off_unless_explicitly_enabled(self):
        """deploy-rancher so roda com a variavel RANCHER_DEPLOY_ENABLED == 'true' (desligado por padrao)."""
        job = yaml.safe_load(text(".github/workflows/ci-cd.yml"))["jobs"]["deploy-rancher"]
        self.assertIn("vars.RANCHER_DEPLOY_ENABLED == 'true'", job["if"])


class DocsTest(unittest.TestCase):
    def test_should_document_architecture_with_mermaid_and_how_to_run(self):
        """README raiz tem diagrama Mermaid, como rodar testes e o .mcp.json."""
        readme = text("README.md")
        self.assertIn("```mermaid", readme)
        self.assertIn(".mcp.json", readme)
        self.assertIn("docker compose", readme)


if __name__ == "__main__":
    unittest.main()
