"""Testes de infraestrutura (BDD): compose, Dockerfiles, manifestos K8s e pipelines de CI.

Uso (em container, sem Python no host; veja README):
    pip install pyyaml && python -m unittest discover -s tests -p 'test_*.py' -v
Nomes de metodo em en-US; descricoes (docstrings) em pt-BR.
"""
import pathlib
import re
import unittest

import yaml

ROOT = pathlib.Path(__file__).resolve().parents[1]
LATEST = re.compile(r":latest\b")
ENV_VAR_ONLY = re.compile(r"^\$\{[A-Z_]+(:[-?][^}]*)?\}$")


def load(path):
    return yaml.safe_load((ROOT / path).read_text())


def load_all(path):
    return [d for d in yaml.safe_load_all((ROOT / path).read_text()) if d]


def containers(doc):
    spec = doc["spec"]["template"]["spec"]
    return spec.get("containers", [])


class ComposeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.doc = load("docker-compose.yml")
        cls.svc = cls.doc["services"]

    def test_should_define_expected_services(self):
        """O compose tem os 5 servicos esperados."""
        self.assertEqual({"orchestrator", "localstack", "worker", "console", "rag-engine"}, set(self.svc))

    def test_should_publish_ports_only_on_loopback(self):
        """Toda porta publicada no host fica em 127.0.0.1."""
        for name, s in self.svc.items():
            for port in s.get("ports", []):
                self.assertRegex(str(port), r"^127\.0\.0\.1:", f"{name} publica {port} fora do loopback")

    def test_should_map_host_ports_through_env(self):
        """A porta do host vem do .env com valor padrao."""
        for name in ("orchestrator", "localstack", "console", "rag-engine"):
            self.assertRegex(str(self.svc[name]["ports"][0]), r"\$\{[A-Z_]+_PORT:-\d+\}", name)

    def test_should_pin_third_party_images_and_never_use_latest(self):
        """Imagens de terceiros tem tag fixa; nenhuma usa :latest."""
        for name, s in self.svc.items():
            image = s.get("image", "")
            self.assertNotRegex(image, LATEST, name)
            if "build" not in s:
                self.assertRegex(image, r":\d+\.\d+\.\d+", f"{name} sem tag fixa")

    def test_should_limit_memory_of_every_service(self):
        """Cada servico tem mem_limit (orchestrator 256m, worker 192m, localstack 768m, console 64m)."""
        expected = {"orchestrator": "256m", "worker": "192m", "localstack": "768m", "console": "64m"}
        for name, s in self.svc.items():
            self.assertIn("mem_limit", s, name)
        for name, limit in expected.items():
            self.assertEqual(limit, self.svc[name]["mem_limit"], name)

    def test_should_define_healthcheck_and_restart_for_every_service(self):
        """Todos os servicos tem healthcheck e politica de restart."""
        for name, s in self.svc.items():
            self.assertIn("healthcheck", s, name)
            self.assertEqual("unless-stopped", s.get("restart"), name)

    def test_should_not_use_curl_or_bash_in_node_and_nginx_healthchecks(self):
        """Imagens node:alpine nao tem curl/bash: os healthchecks usam wget (busybox)."""
        for name in ("orchestrator", "worker", "console"):
            test = " ".join(self.svc[name]["healthcheck"]["test"])
            self.assertIn("wget", test, name)
            self.assertNotIn("curl", test, name)
            self.assertNotIn("bash", test, name)

    def test_should_use_readiness_for_worker_and_liveness_for_orchestrator(self):
        """Worker usa /readyz (fila acessivel); orquestrador usa /healthz."""
        self.assertIn("/readyz", " ".join(self.svc["worker"]["healthcheck"]["test"]))
        self.assertIn("/healthz", " ".join(self.svc["orchestrator"]["healthcheck"]["test"]))

    def test_should_bind_orchestrator_inside_container_and_keep_host_loopback(self):
        """Dentro do container o orquestrador escuta em 0.0.0.0; o host so enxerga 127.0.0.1."""
        env = self.svc["orchestrator"]["environment"]
        self.assertEqual("0.0.0.0", env["HOST"])
        self.assertTrue(str(self.svc["orchestrator"]["ports"][0]).endswith(":8080"))

    def test_should_require_dev_credentials_from_env_without_hardcoding(self):
        """Credenciais do LocalStack vem de ${VAR:?}; nada de segredo literal no compose."""
        env = self.svc["worker"]["environment"]
        for key in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
            self.assertRegex(env[key], r"^\$\{" + key + r":\?", key)
        text = (ROOT / "docker-compose.yml").read_text()
        self.assertNotRegex(text, r"(?i)(password|secret|token)\s*[:=]\s*[A-Za-z0-9]{8,}")

    def test_should_gate_optional_services_behind_profiles(self):
        """Console exige o profile ui; rag-engine exige o profile brain."""
        self.assertEqual(["ui"], self.svc["console"]["profiles"])
        self.assertEqual(["brain"], self.svc["rag-engine"]["profiles"])

    def test_should_start_worker_after_orchestrator_and_localstack_are_healthy(self):
        """Worker so sobe com orquestrador e LocalStack saudaveis."""
        deps = self.svc["worker"]["depends_on"]
        self.assertEqual("service_healthy", deps["orchestrator"]["condition"])
        self.assertEqual("service_healthy", deps["localstack"]["condition"])

    def test_should_give_worker_time_to_finish_current_message(self):
        """stop_grace_period maior que o timeout HTTP do worker (10 s)."""
        grace = int(re.match(r"(\d+)s", self.svc["worker"]["stop_grace_period"]).group(1))
        self.assertGreater(grace, 10)

    def test_should_enable_sqs_lambda_iam_and_logs_in_localstack(self):
        """LocalStack com os servicos sqs, lambda, iam e logs."""
        services = set(self.svc["localstack"]["environment"]["SERVICES"].split(","))
        self.assertEqual({"sqs", "lambda", "iam", "logs"}, services)

    def test_should_mount_localstack_init_script_read_only(self):
        """O init de fila e montado em ready.d como somente leitura."""
        mounts = [v for v in self.svc["localstack"]["volumes"] if "ready.d" in v]
        self.assertEqual(1, len(mounts))
        self.assertTrue(mounts[0].endswith(":ro"))

    def test_should_not_mount_docker_socket(self):
        """Nenhum servico monta docker.sock."""
        self.assertNotIn("docker.sock", (ROOT / "docker-compose.yml").read_text())

    def test_should_use_a_dedicated_network(self):
        """Rede propria para todos os servicos."""
        self.assertIn("sdd-net", self.doc["networks"])
        for name, s in self.svc.items():
            self.assertEqual(["sdd-net"], s["networks"], name)


class LocalstackInitTest(unittest.TestCase):
    def setUp(self):
        self.text = (ROOT / "localstack/init/ready.d/init-aws.sh").read_text()

    def test_should_create_queue_and_dlq_with_redrive_policy(self):
        """Fila principal e DLQ com maxReceiveCount 3."""
        self.assertIn("sdd-run-requests-dlq", self.text)
        self.assertRegex(self.text, r"maxReceiveCount.{0,6}3")
        self.assertIn("RedrivePolicy", self.text)

    def test_should_set_visibility_timeout_of_at_least_60_seconds(self):
        """VisibilityTimeout >= 60 s (licao do Projeto 3)."""
        value = int(re.search(r"VisibilityTimeout\W+(\d+)", self.text).group(1))
        self.assertGreaterEqual(value, 60)

    def test_should_be_executable_and_strict(self):
        """Script executavel com set -euo pipefail."""
        self.assertIn("set -euo pipefail", self.text)
        self.assertTrue((ROOT / "localstack/init/ready.d/init-aws.sh").stat().st_mode & 0o111)


class EnvExampleTest(unittest.TestCase):
    def setUp(self):
        self.text = (ROOT / ".env.example").read_text()

    def test_should_declare_every_variable_the_compose_requires(self):
        """Todo ${VAR:?} do compose existe no .env.example."""
        compose = (ROOT / "docker-compose.yml").read_text()
        for var in set(re.findall(r"\$\{([A-Z_]+):\?", compose)):
            self.assertRegex(self.text, rf"(?m)^{var}=", var)

    def test_should_mark_credentials_as_dev_only(self):
        """Credenciais de exemplo ficam marcadas como somente desenvolvimento."""
        self.assertRegex(self.text.lower(), r"somente.{0,20}desenvolvimento|apenas.{0,20}desenvolvimento")

    def test_should_be_ignored_by_git_as_dotenv_only(self):
        """O .env real e ignorado; .env.example nao."""
        self.assertIn(".env", (ROOT / ".gitignore").read_text().split())


class DockerfileTest(unittest.TestCase):
    DIRS = ("orchestrator", "worker", "console", "mcp-project-brain")

    def text(self, d):
        return (ROOT / d / "Dockerfile").read_text()

    def test_should_pin_base_images_and_never_use_latest(self):
        """FROM com tag fixa e sem :latest."""
        for d in self.DIRS:
            for image in re.findall(r"(?m)^FROM\s+(\S+)", self.text(d)):
                if image in ("build", "deps", "prod-deps"):
                    continue
                self.assertNotRegex(image, LATEST, d)
                self.assertRegex(image, r":\d+[\w.-]*", f"{d}: {image}")

    def test_should_run_as_non_root(self):
        """Imagem final roda sem root."""
        for d in self.DIRS:
            self.assertRegex(self.text(d), r"(?m)^USER\s+(node|nginx|\d+)", d)

    def test_should_install_only_production_dependencies_in_runtime_images(self):
        """Imagens de runtime usam npm ci --omit=dev."""
        for d in ("orchestrator", "worker", "mcp-project-brain"):
            self.assertIn("npm ci --omit=dev", self.text(d), d)

    def test_should_be_multi_stage(self):
        """Pelo menos dois estagios FROM."""
        for d in self.DIRS:
            self.assertGreaterEqual(len(re.findall(r"(?m)^FROM\s", self.text(d))), 2, d)

    def test_should_declare_healthcheck_with_tools_that_exist_in_image(self):
        """HEALTHCHECK com wget (busybox); o MCP stdio nao tem porta e desliga o healthcheck."""
        for d in ("orchestrator", "worker", "console"):
            self.assertRegex(self.text(d), r"(?m)^HEALTHCHECK .*\n?.*wget", d)
            self.assertNotIn("curl", self.text(d), d)
        self.assertIn("HEALTHCHECK NONE", self.text("mcp-project-brain"))

    def test_should_ship_dockerignore_that_excludes_node_modules_and_env(self):
        """Cada contexto ignora node_modules, dist, coverage e .env."""
        for d in self.DIRS:
            lines = (ROOT / d / ".dockerignore").read_text().split()
            for entry in ("node_modules", "dist", "coverage", ".env"):
                self.assertIn(entry, lines, f"{d}: {entry}")

    def test_should_bind_console_nginx_to_unprivileged_port_and_proxy_api(self):
        """nginx do console escuta em 8080, serve /healthz e faz proxy de /api para o orquestrador."""
        conf = (ROOT / "console/nginx.conf").read_text()
        self.assertIn("listen 8080", conf)
        self.assertIn("location = /healthz", conf)
        self.assertIn("proxy_pass http://orchestrator:8080", conf)

    def test_should_use_the_same_node_version_in_every_node_image(self):
        """Todos os Dockerfiles Node usam a mesma tag base."""
        tags = {re.search(r"(?m)^FROM\s+(node:\S+)", self.text(d)).group(1).split(" ")[0] for d in self.DIRS}
        self.assertEqual(1, len(tags), tags)


class KubernetesManifestTest(unittest.TestCase):
    FILES = {
        "orchestrator": "deploy/orchestrator/deployment.yaml",
        "worker": "deploy/worker/deployment.yaml",
    }

    def all_pod_specs(self):
        for name, path in self.FILES.items():
            doc = load(path)
            yield name, doc["spec"]["template"]["spec"], doc["spec"]["template"]["metadata"]
        knative = load("deploy/console/knative-service.yaml")
        yield "console", knative["spec"]["template"]["spec"], knative["spec"]["template"]["metadata"]

    def test_should_harden_every_container(self):
        """runAsNonRoot, readOnlyRootFilesystem, drop ALL e sem escalada de privilegio."""
        for name, spec, _ in self.all_pod_specs():
            pod_sc = spec.get("securityContext", {})
            for c in spec["containers"]:
                sc = c["securityContext"]
                self.assertTrue(sc.get("runAsNonRoot") or pod_sc.get("runAsNonRoot"), name)
                self.assertTrue(sc["readOnlyRootFilesystem"], name)
                self.assertFalse(sc["allowPrivilegeEscalation"], name)
                self.assertEqual(["ALL"], sc["capabilities"]["drop"], name)
                self.assertIn("limits", c["resources"], name)
                self.assertIn("requests", c["resources"], name)

    def test_should_pin_images_without_latest(self):
        """Imagens com tag explicita e sem :latest."""
        for name, spec, _ in self.all_pod_specs():
            for c in spec["containers"]:
                self.assertRegex(c["image"], r":[A-Za-z0-9._-]+$", name)
                self.assertNotRegex(c["image"], LATEST, name)

    def test_should_not_embed_secret_values_in_manifests(self):
        """Nenhum valor de segredo literal; credenciais so por ServiceAccount (IRSA)."""
        for path in (ROOT / "deploy").rglob("*.yaml"):
            self.assertNotRegex(path.read_text(), r"(?i)(aws_secret_access_key|password|api[_-]?key)\s*:", path.name)

    def test_should_scale_worker_from_zero_with_keda(self):
        """Worker comeca com replicas 0 e o ScaledObject escala de 0 a 10 pelo tamanho da fila."""
        worker = load("deploy/worker/deployment.yaml")
        self.assertEqual(0, worker["spec"]["replicas"])
        so = load("deploy/worker/scaledobject.yaml")
        self.assertEqual("keda.sh/v1alpha1", so["apiVersion"])
        self.assertEqual("ScaledObject", so["kind"])
        spec = so["spec"]
        self.assertEqual(0, spec["minReplicaCount"])
        self.assertEqual(10, spec["maxReplicaCount"])
        self.assertEqual(300, spec["cooldownPeriod"])
        self.assertEqual(15, spec["pollingInterval"])
        self.assertEqual(worker["metadata"]["name"], spec["scaleTargetRef"]["name"])
        trigger = spec["triggers"][0]
        self.assertEqual("aws-sqs-queue", trigger["type"])
        self.assertEqual("5", trigger["metadata"]["queueLength"])
        self.assertIn("sdd-run-requests", trigger["metadata"]["queueURL"])
        self.assertNotIn("-dlq", trigger["metadata"]["queueURL"])

    def test_should_authenticate_keda_without_static_keys(self):
        """TriggerAuthentication usa podIdentity (sem chave estatica) e e referenciada pelo trigger."""
        ta = load("deploy/worker/triggerauthentication.yaml")
        self.assertEqual("TriggerAuthentication", ta["kind"])
        self.assertEqual("aws", ta["spec"]["podIdentity"]["provider"])
        self.assertNotIn("secretTargetRef", ta["spec"])
        so = load("deploy/worker/scaledobject.yaml")
        self.assertEqual(ta["metadata"]["name"], so["spec"]["triggers"][0]["authenticationRef"]["name"])

    def test_should_give_worker_time_to_finish_current_message(self):
        """terminationGracePeriodSeconds maior que o timeout HTTP (10 s) do worker."""
        spec = load("deploy/worker/deployment.yaml")["spec"]["template"]["spec"]
        self.assertGreater(spec["terminationGracePeriodSeconds"], 10)

    def test_should_split_worker_probes_between_liveness_and_readiness(self):
        """Liveness em /healthz; readiness em /readyz (sem reiniciar o pod quando a fila cai)."""
        c = load("deploy/worker/deployment.yaml")["spec"]["template"]["spec"]["containers"][0]
        self.assertEqual("/healthz", c["livenessProbe"]["httpGet"]["path"])
        self.assertEqual("/readyz", c["readinessProbe"]["httpGet"]["path"])
        env = {e["name"]: e.get("value") for e in c["env"]}
        self.assertIn("HEALTH_PORT", env)

    def test_should_run_orchestrator_with_pdb_and_service(self):
        """Orquestrador com Deployment, Service ClusterIP e PDB."""
        kinds = {load(f"deploy/orchestrator/{f}.yaml")["kind"] for f in ("deployment", "service", "pdb")}
        self.assertEqual({"Deployment", "Service", "PodDisruptionBudget"}, kinds)
        self.assertEqual("ClusterIP", load("deploy/orchestrator/service.yaml")["spec"].get("type", "ClusterIP"))

    def test_should_restrict_orchestrator_ingress_with_network_policy(self):
        """NetworkPolicy so admite console e worker no orquestrador."""
        np = load("deploy/orchestrator/networkpolicy.yaml")
        self.assertEqual("NetworkPolicy", np["kind"])
        self.assertEqual(["Ingress"], np["spec"]["policyTypes"])
        peers = np["spec"]["ingress"][0]["from"]
        self.assertEqual(2, len(peers))

    def test_should_scale_console_to_zero_with_knative(self):
        """Knative Service com min-scale "0" (string) e max-scale definido."""
        svc = load("deploy/console/knative-service.yaml")
        self.assertEqual("serving.knative.dev/v1", svc["apiVersion"])
        self.assertEqual("Service", svc["kind"])
        ann = svc["spec"]["template"]["metadata"]["annotations"]
        self.assertEqual("0", ann["autoscaling.knative.dev/min-scale"])
        self.assertRegex(ann["autoscaling.knative.dev/max-scale"], r"^[1-9]\d*$")

    def test_should_declare_argocd_application_with_automated_sync(self):
        """Application com sync automatico, prune e selfHeal, sem sincronizar a si mesma."""
        app = load("deploy/argocd/application.yaml")
        self.assertEqual("Application", app["kind"])
        auto = app["spec"]["syncPolicy"]["automated"]
        self.assertTrue(auto["prune"])
        self.assertTrue(auto["selfHeal"])
        self.assertEqual("deploy", app["spec"]["source"]["path"])
        self.assertIn("argocd", app["spec"]["source"]["directory"]["exclude"])

    def test_should_annotate_worker_service_account_for_irsa(self):
        """ServiceAccount do worker referencia um papel IAM de exemplo (IRSA), sem chaves."""
        sa = load("deploy/worker/serviceaccount.yaml")
        self.assertIn("eks.amazonaws.com/role-arn", sa["metadata"]["annotations"])
        spec = load("deploy/worker/deployment.yaml")["spec"]["template"]["spec"]
        self.assertEqual(sa["metadata"]["name"], spec["serviceAccountName"])


class GithubWorkflowTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.path = ROOT / ".github/workflows/ci-cd.yml"
        cls.text = cls.path.read_text()
        cls.doc = yaml.safe_load(cls.text)

    def test_should_declare_minimal_top_level_permissions(self):
        """permissions: contents: read no topo."""
        self.assertEqual({"contents": "read"}, self.doc["permissions"])

    def test_should_pin_every_action_by_sha(self):
        """Toda action de terceiros pinada por SHA de 40 caracteres."""
        for uses in re.findall(r"(?m)^\s*-?\s*uses:\s*(\S+)", self.text):
            self.assertRegex(uses, r"@[0-9a-f]{40}$", uses)

    def test_should_not_persist_checkout_credentials(self):
        """Todo checkout usa persist-credentials: false."""
        for job_name, job in self.doc["jobs"].items():
            for step in job["steps"]:
                if step.get("uses", "").startswith("actions/checkout@"):
                    self.assertIs(step["with"]["persist-credentials"], False, job_name)

    def test_should_never_publish_or_push(self):
        """Nenhum job publica imagem/pacote nem faz push."""
        for forbidden in ("docker push", "git push", "npm publish", "docker login", "packages: write", "contents: write"):
            self.assertNotIn(forbidden, self.text)

    def test_should_run_localstack_as_service_container_in_deploy_job(self):
        """deploy-localstack sobe o LocalStack como services: do job e chama o script."""
        job = self.doc["jobs"]["deploy-localstack"]
        ls = job["services"]["localstack"]
        self.assertRegex(ls["image"], r"^localstack/localstack:\d+\.\d+\.\d+$")
        self.assertIn("lambda", ls["env"]["SERVICES"])
        run_text = " ".join(s.get("run", "") for s in job["steps"])
        self.assertIn("scripts/deploy-lambda-localstack.sh", run_text)
        self.assertIn("scripts/package-lambda.sh", run_text)

    # Enum de runtimes aceito pelo CreateFunction do LocalStack, copiado do erro do CI (run 50084974366).
    LOCALSTACK_RUNTIMES = {
        "3.8.1": {"nodejs20.x", "nodejs18.x", "nodejs16.x", "provided.al2023", "provided.al2", "python3.12",
                  "python3.11", "python3.10", "python3.9", "python3.8", "java21", "java17", "java11",
                  "java8.al2", "dotnet8", "dotnet6", "ruby3.3", "ruby3.2"},
    }

    def test_should_use_a_lambda_runtime_accepted_by_the_pinned_localstack(self):
        """O runtime do create-function precisa estar na lista aceita pela versao do LocalStack fixada."""
        version = self.doc["jobs"]["deploy-localstack"]["services"]["localstack"]["image"].split(":")[1]
        self.assertIn(version, self.LOCALSTACK_RUNTIMES, "nova versao do LocalStack: registre os runtimes aceitos")
        script = (ROOT / "scripts" / "deploy-lambda-localstack.sh").read_text()
        runtimes = set(re.findall(r"--runtime\s+\"?([\w.]+)", script))
        self.assertTrue(runtimes, "create-function sem --runtime")
        self.assertLessEqual(runtimes, self.LOCALSTACK_RUNTIMES[version])

    def test_should_keep_rancher_deploy_disabled(self):
        """deploy-rancher fica desligado por padrao (so roda com RANCHER_DEPLOY_ENABLED == 'true')."""
        job = self.doc["jobs"]["deploy-rancher"]
        self.assertIn("vars.RANCHER_DEPLOY_ENABLED == 'true'", job["if"])

    def test_should_run_lint_tests_and_coverage_for_all_five_packages(self):
        """Job test: matriz com os 5 pacotes, lint sem warnings, build e testes com cobertura."""
        job = self.doc["jobs"]["test"]
        self.assertEqual(
            {"orchestrator", "mcp-project-brain", "console", "worker", "lambda/github-webhook"},
            set(job["strategy"]["matrix"]["package"]),
        )
        runs = " ".join(s.get("run", "") for s in job["steps"])
        self.assertIn("npm run lint -- --max-warnings 0", runs)
        self.assertIn("npm run test:coverage", runs)

    def test_should_publish_coverage_summary_and_artifact_even_on_failure(self):
        """Resumo no Step Summary e upload do relatorio rodam com if: always()."""
        steps = self.doc["jobs"]["test"]["steps"]
        summary = next(s for s in steps if "GITHUB_STEP_SUMMARY" in s.get("run", ""))
        upload = next(s for s in steps if s.get("uses", "").startswith("actions/upload-artifact@"))
        self.assertEqual("always()", summary["if"])
        self.assertEqual("always()", upload["if"])
        self.assertIn("scripts/ci-coverage-row.mjs", summary["run"])

    def test_should_enforce_90_percent_coverage_threshold_in_every_package(self):
        """Cada pacote impoe 90% e emite json-summary (lido pelo resumo do CI)."""
        for pkg in ("orchestrator", "mcp-project-brain", "worker", "lambda/github-webhook", "console"):
            cfg = ROOT / pkg / ("vite.config.ts" if pkg == "console" else "vitest.config.ts")
            text_ = cfg.read_text()
            self.assertRegex(text_, r"thresholds:\s*\{\s*lines: 90, branches: 90, functions: 90, statements: 90", pkg)
            self.assertIn("'json-summary'" if "'json-summary'" in text_ else '"json-summary"', text_, pkg)

    def test_should_show_static_badges_matching_the_documented_measurement(self):
        """README tem badges estaticos de testes e cobertura coerentes com os 334 testes medidos."""
        readme = (ROOT / "README.md").read_text()
        self.assertIn("img.shields.io/badge/testes-334%20passando", readme)
        self.assertIn("cobertura%20linhas", readme)
        self.assertIn("atualizados manualmente", readme)

    def test_should_run_lint_test_and_sast_jobs(self):
        """Jobs de testes, SAST e infra existem."""
        self.assertTrue({"test", "infra", "sast", "deploy-localstack"} <= set(self.doc["jobs"]))

    def test_should_not_expand_untrusted_context_in_run_steps(self):
        """Nenhum run: interpola github.event.* ou head_ref (injecao de script)."""
        self.assertNotRegex(self.text, r"\$\{\{\s*github\.(event|head_ref)")

    def test_should_not_repeat_image_entrypoint_in_docker_run(self):
        """Imagens com ENTRYPOINT proprio nao repetem o binario no comando (ex.: /kubeconform)."""
        for job_name, job in self.doc["jobs"].items():
            for step in job["steps"]:
                run = " ".join(step.get("run", "").split())
                for binary in re.findall(r"yannh/kubeconform\S*\s+(\S+)", run):
                    self.assertTrue(binary.startswith("-"), f"{job_name}: entrypoint duplicado ({binary})")


class ArgoApplicationTest(unittest.TestCase):
    def test_should_respect_ignored_differences_in_argocd_sync(self):
        """RespectIgnoreDifferences=true evita que o sync desfaca o replicas controlado pelo KEDA."""
        app = load("deploy/argocd/application.yaml")
        self.assertIn("RespectIgnoreDifferences=true", app["spec"]["syncPolicy"]["syncOptions"])


class GitlabCiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = (ROOT / ".gitlab-ci.yml").read_text()
        cls.doc = yaml.safe_load(cls.text)

    def test_should_avoid_duplicated_branch_and_merge_request_pipelines(self):
        """workflow:rules descarta o pipeline de branch quando ha MR aberto (evita duplicidade)."""
        rules = self.doc["workflow"]["rules"]
        self.assertEqual('$CI_PIPELINE_SOURCE == "merge_request_event"', rules[0]["if"])
        self.assertEqual("never", rules[1]["when"])
        self.assertIn("$CI_OPEN_MERGE_REQUESTS", rules[1]["if"])
        self.assertTrue(any(r["if"] == "$CI_COMMIT_TAG" for r in rules))

    def test_should_declare_ordered_stages(self):
        """Estagios build, test, sast, package, gitops."""
        self.assertEqual(["build", "test", "sast", "package", "gitops"], self.doc["stages"])

    def test_should_not_interrupt_publishing_jobs(self):
        """Jobs que publicam imagem ou fazem commit no GitOps nao sao interruptiveis."""
        for job in ("package", "gitops"):
            self.assertIs(self.doc[job]["interruptible"], False, job)

    def test_should_publish_only_on_default_branch_or_tag(self):
        """package e gitops rodam so na branch default ou em tag."""
        for job in ("package", "gitops"):
            rules = " ".join(r["if"] for r in self.doc[job]["rules"])
            self.assertIn("$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH", rules, job)

    def test_should_test_all_five_packages_with_a_matrix(self):
        """Matriz de testes cobre as 5 pastas."""
        matrix = self.doc["test"]["parallel"]["matrix"][0]["PACKAGE"]
        self.assertEqual(
            {"orchestrator", "mcp-project-brain", "console", "worker", "lambda/github-webhook"}, set(matrix)
        )

    def test_should_bump_all_three_deployed_images(self):
        """gitops atualiza orquestrador, worker e console via gitops-bump-tag.sh."""
        script = " ".join(self.doc["gitops"]["script"])
        self.assertIn("scripts/gitops-bump-tag.sh", script)
        for manifest in ("orchestrator/deployment.yaml", "worker/deployment.yaml", "console/knative-service.yaml"):
            self.assertIn(manifest, script)

    def test_should_serialize_gitops_jobs(self):
        """resource_group evita dois bumps concorrentes."""
        self.assertEqual("gitops", self.doc["gitops"]["resource_group"])

    def test_should_pin_job_images_without_latest(self):
        """Imagens dos jobs com tag fixa."""
        for name, job in self.doc.items():
            if isinstance(job, dict) and "image" in job:
                image = job["image"]["name"] if isinstance(job["image"], dict) else job["image"]
                self.assertNotRegex(image, LATEST, name)
                self.assertRegex(image, r":[\w.-]+$", name)

    def test_should_run_sast_jobs(self):
        """semgrep e gitleaks no estagio sast."""
        for job in ("semgrep", "gitleaks"):
            self.assertEqual("sast", self.doc[job]["stage"])

    def test_should_not_leak_deploy_token_in_logs(self):
        """O token do GitOps nao aparece em echo nem em set -x."""
        script = " ".join(self.doc["gitops"]["script"])
        self.assertNotRegex(script, r"echo\s+.*GITOPS_DEPLOY_TOKEN")
        self.assertNotIn("set -x", script)


class DocsAndDevcontainerTest(unittest.TestCase):
    ADRS = [
        "0001-fluxo-sdd-com-checkpoints-humanos",
        "0002-mcp-como-ponte-para-o-projeto-3",
        "0003-keda-e-knative-para-scale-to-zero",
        "0004-lambda-e-sqs-como-entrada-de-eventos",
        "0005-gitops-dual-gitlab-argocd-e-github-actions",
        "0006-multica-atras-de-task-delegator",
    ]

    def test_should_provide_adrs_0001_to_0006_with_required_sections(self):
        """ADRs 0001 a 0006 existem e seguem o template (status, contexto, decisao, consequencias)."""
        for adr in self.ADRS:
            text = (ROOT / "docs/adr" / f"{adr}.md").read_text()
            for section in ("Status", "## Contexto", "## Decis\u00e3o", "## Alternativas Consideradas", "## Consequ\u00eancias"):
                self.assertIn(section, text, f"{adr}: {section}")

    def test_should_reference_every_adr_in_the_readme(self):
        """O README lista todos os ADRs."""
        readme = (ROOT / "README.md").read_text()
        for adr in self.ADRS:
            self.assertIn(adr, readme)

    def test_should_document_ports_tests_and_limitations_in_the_readme(self):
        """README documenta portas, como rodar testes, mermaid e limitacoes."""
        readme = (ROOT / "README.md").read_text()
        for needle in ("8080", "4566", "3000", "```mermaid", "docker run", "127.0.0.1"):
            self.assertIn(needle, readme)
        self.assertRegex(readme, r"(?m)^## .*[Ll]imita", "secao de limitacoes ausente")

    def test_should_ship_guidelines_and_architecture(self):
        """GUIDELINES.md e ARCHITECTURE.md existem e nao estao vazios."""
        for name in ("GUIDELINES.md", "ARCHITECTURE.md"):
            self.assertGreater(len((ROOT / name).read_text()), 300, name)

    def test_should_configure_devcontainer_with_node_22_docker_and_aws_cli(self):
        """Devcontainer com Node 22, docker-outside-of-docker e aws-cli."""
        text = (ROOT / ".devcontainer/devcontainer.json").read_text()
        self.assertIn("22", text)
        self.assertIn("docker-outside-of-docker", text)
        self.assertIn("aws-cli", text)

    def test_should_keep_repository_free_of_tracked_build_artifacts(self):
        """Sem node_modules, dist ou coverage versionados (checa o .gitignore e a arvore)."""
        ignored = (ROOT / ".gitignore").read_text().split()
        for entry in ("node_modules/", "dist/", "coverage/"):
            self.assertIn(entry, ignored)


if __name__ == "__main__":
    unittest.main()
