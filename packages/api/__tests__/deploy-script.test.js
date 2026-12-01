/**
 * scripts/deploy.sh deploys the image CI published for one commit of main.
 * It never builds, and it goes back to the previous image when the new
 * container does not become healthy.
 *
 * The script runs against a real git repository made for the test, with a
 * local "origin". `docker` is replaced by a small script that records how it
 * was called, so nothing is pulled, started or stopped.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const IMAGE = "ghcr.io/lagoon-tech-systems/cockpit";

const DOCKER_STUB = `#!/usr/bin/env bash
echo "COCKPIT_IMAGE=\${COCKPIT_IMAGE:-} $*" >> "$DOCKER_STUB_LOG"
args="$*"
case "$1" in
  pull) [ "$DOCKER_STUB_PULL" = "ok" ] || exit 1 ;;
  inspect)
    case "$args" in
      *image.revision*) echo "$DOCKER_STUB_LABEL" ;;
      *State.Health.Status*)
        running="$(cat "$DOCKER_STUB_STATE" 2>/dev/null || true)"
        case "$running" in
          *"$DOCKER_STUB_UNHEALTHY"*) echo "unhealthy" ;;
          *) echo "healthy" ;;
        esac ;;
      *) echo "sha256:the-image-that-ran-before" ;;
    esac ;;
  compose)
    case "$args" in
      *" config --images "*)
        case "$DOCKER_STUB_COMPOSE_IMAGE" in
          follows) echo "\${COCKPIT_IMAGE:-}" ;;
          *) echo "$DOCKER_STUB_COMPOSE_IMAGE" ;;
        esac ;;
      *" up "*) echo "\${COCKPIT_IMAGE:-}" > "$DOCKER_STUB_STATE" ;;
    esac ;;
esac
exit 0
`;

// git must not see the repository or the hook this test may be running under.
function cleanEnv(extra) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("GIT_")) env[key] = value;
  }
  return { ...env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", ...extra };
}

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8", env: cleanEnv({}) },
  );
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

describe("scripts/deploy.sh", () => {
  let dir;
  let work;
  let log;
  let onMain;
  let notOnMain;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-deploy-script-"));
    work = path.join(dir, "work");
    fs.mkdirSync(path.join(work, "scripts"), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, "scripts", "deploy.sh"), path.join(work, "scripts", "deploy.sh"));
    fs.copyFileSync(path.join(REPO_ROOT, "docker-compose.yml"), path.join(work, "docker-compose.yml"));

    git(dir, "init", "--quiet", "--bare", "--initial-branch=main", "origin.git");
    git(work, "init", "--quiet", "--initial-branch=main");
    git(work, "remote", "add", "origin", path.join(dir, "origin.git"));
    git(work, "add", ".");
    git(work, "commit", "--quiet", "--message", "on main");
    git(work, "push", "--quiet", "origin", "main");
    onMain = git(work, "rev-parse", "HEAD");

    git(work, "switch", "--quiet", "--create", "side");
    fs.writeFileSync(path.join(work, "side.txt"), "not on main\n");
    git(work, "add", ".");
    git(work, "commit", "--quiet", "--message", "on a side branch");
    notOnMain = git(work, "rev-parse", "HEAD");
    git(work, "switch", "--quiet", "main");

    fs.writeFileSync(path.join(dir, "docker"), DOCKER_STUB, { mode: 0o755 });
    log = path.join(dir, "docker.log");
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function run(args, { label, pull = "ok", unhealthy = "no-image-is-unhealthy", composeImage = "follows" } = {}) {
    fs.writeFileSync(log, "");
    fs.rmSync(path.join(dir, "state"), { force: true });
    const result = spawnSync("bash", [path.join(work, "scripts", "deploy.sh"), ...args], {
      cwd: dir,
      encoding: "utf8",
      env: cleanEnv({
        PATH: `${dir}:${process.env.PATH}`,
        DOCKER_STUB_LOG: log,
        DOCKER_STUB_STATE: path.join(dir, "state"),
        DOCKER_STUB_LABEL: label === undefined ? args[0] : label,
        DOCKER_STUB_PULL: pull,
        DOCKER_STUB_UNHEALTHY: unhealthy,
        DOCKER_STUB_COMPOSE_IMAGE: composeImage,
        HEALTH_TRIES: "2",
        HEALTH_WAIT: "0",
      }),
    });
    const calls = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
    return { status: result.status, output: result.stdout + result.stderr, calls };
  }

  const starts = (calls) => calls.filter((call) => / compose .* up /.test(call));

  test("deploys the image published for a commit of main, without building", () => {
    const { status, output, calls } = run([onMain]);
    expect(status).toBe(0);
    expect(calls.some((call) => call.endsWith(`pull ${IMAGE}:sha-${onMain}`))).toBe(true);
    expect(starts(calls)).toHaveLength(1);
    expect(starts(calls)[0]).toContain(`COCKPIT_IMAGE=${IMAGE}:sha-${onMain} `);
    expect(starts(calls)[0]).toContain("--no-build");
    expect(calls.some((call) => /\bbuild\b/.test(call.replace("--no-build", "")))).toBe(false);
    expect(output).toMatch(new RegExp(`deploy record: commit=${onMain} .*health=ok rolled_back=no`));
  });

  test("keeps the image that ran before under the rollback tag, before starting the new one", () => {
    const { calls } = run([onMain]);
    const tagged = calls.findIndex((call) => call.includes(`tag sha256:the-image-that-ran-before ${IMAGE}:rollback`));
    const started = calls.findIndex((call) => / compose .* up /.test(call));
    expect(tagged).toBeGreaterThan(-1);
    expect(tagged).toBeLessThan(started);
  });

  test("refuses a commit that is not on main, before any docker call", () => {
    const { status, output, calls } = run([notOnMain]);
    expect(status).not.toBe(0);
    expect(output).toMatch(/not on main/);
    expect(calls).toEqual([]);
  });

  test("refuses something that is not a full commit id, before any docker call", () => {
    for (const bad of ["main", "latest", onMain.slice(0, 7)]) {
      const { status, calls } = run([bad]);
      expect(status).not.toBe(0);
      expect(calls).toEqual([]);
    }
  });

  test("refuses to run without an argument: it never deploys whatever is newest", () => {
    const { status, calls } = run([]);
    expect(status).not.toBe(0);
    expect(calls).toEqual([]);
  });

  test("refuses an image whose revision label is another commit, before touching what runs", () => {
    const { status, output, calls } = run([onMain], { label: notOnMain });
    expect(status).not.toBe(0);
    expect(output).toMatch(/revision/);
    expect(starts(calls)).toHaveLength(0);
    expect(calls.some((call) => / tag /.test(call))).toBe(false);
  });

  test("stops when the image cannot be pulled, before touching what runs", () => {
    const { status, calls } = run([onMain], { pull: "fails" });
    expect(status).not.toBe(0);
    expect(starts(calls)).toHaveLength(0);
  });

  test("refuses compose files that would start another image, before touching what runs", () => {
    const { status, output, calls } = run([onMain], { composeImage: "work-cockpit-api" });
    expect(status).not.toBe(0);
    expect(output).toMatch(/would start 'work-cockpit-api'/);
    expect(output).not.toMatch(/deploy record: .*health=ok/);
    expect(starts(calls)).toHaveLength(0);
    expect(calls.some((call) => / tag /.test(call))).toBe(false);
  });

  test("--rollback refuses such compose files too", () => {
    const { status, output, calls } = run(["--rollback"], { composeImage: "work-cockpit-api" });
    expect(status).not.toBe(0);
    expect(output).toMatch(/would start 'work-cockpit-api'/);
    expect(starts(calls)).toHaveLength(0);
  });

  test("goes back to the previous image when the new container does not become healthy", () => {
    const { status, output, calls } = run([onMain], { unhealthy: `sha-${onMain}` });
    expect(status).not.toBe(0);
    expect(starts(calls)).toHaveLength(2);
    expect(starts(calls)[1]).toContain(`COCKPIT_IMAGE=${IMAGE}:rollback `);
    expect(starts(calls)[1]).toContain("--no-build");
    expect(output).toMatch(new RegExp(`deploy record: commit=${onMain} .*health=failed rolled_back=yes`));
  });

  test("--rollback starts the image kept under the rollback tag, without building", () => {
    const { status, calls } = run(["--rollback"]);
    expect(status).toBe(0);
    expect(starts(calls)).toHaveLength(1);
    expect(starts(calls)[0]).toContain(`COCKPIT_IMAGE=${IMAGE}:rollback `);
    expect(starts(calls)[0]).toContain("--no-build");
  });
});
