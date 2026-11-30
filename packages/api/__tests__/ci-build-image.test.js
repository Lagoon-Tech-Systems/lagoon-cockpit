/**
 * scripts/ci-build-image.sh builds the API image, labels it with its commit
 * and checks that a container made from it answers. CI runs it for a pull
 * request and again before an image is published.
 *
 * `docker` is replaced by a small script that records how it was called, so
 * the test builds and starts nothing.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const SCRIPT = path.join(REPO_ROOT, "scripts", "ci-build-image.sh");
const IMAGE = "ghcr.io/example/cockpit:sha-0123456789abcdef0123456789abcdef01234567";
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

const DOCKER_STUB = `#!/usr/bin/env bash
echo "$*" >> "$DOCKER_STUB_LOG"
case "$1" in
  run) echo "container-id" ;;
  exec)
    if [ "$DOCKER_STUB_ANSWER" = "ok" ]; then
      echo '{"service":"lagoon-cockpit-api","status":"ok"}'
    else
      echo "wget: can't connect to remote host" >&2
      exit 1
    fi ;;
  inspect) echo "$DOCKER_STUB_LABEL" ;;
esac
exit 0
`;

describe("scripts/ci-build-image.sh", () => {
  let dir;
  let log;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-image-script-"));
    log = path.join(dir, "docker.log");
    fs.writeFileSync(path.join(dir, "docker"), DOCKER_STUB, { mode: 0o755 });
    fs.writeFileSync(log, "");
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function run(args, { answer = "ok", label = COMMIT } = {}) {
    const result = spawnSync("bash", [SCRIPT, ...args], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        DOCKER_STUB_LOG: log,
        DOCKER_STUB_ANSWER: answer,
        DOCKER_STUB_LABEL: label,
        IMAGE_CHECK_TRIES: "2",
        IMAGE_CHECK_WAIT: "0",
      },
    });
    const calls = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
    return { status: result.status, output: result.stdout + result.stderr, calls };
  }

  test("builds packages/api under the given name, labelled with the commit", () => {
    const { status, calls } = run([IMAGE, COMMIT]);
    expect(status).toBe(0);
    const build = calls.find((call) => call.startsWith("build "));
    expect(build).toContain(`--label org.opencontainers.image.revision=${COMMIT}`);
    expect(build).toContain(`-t ${IMAGE}`);
    expect(build.endsWith(" packages/api")).toBe(true);
  });

  test("starts a container from that image and removes it afterwards", () => {
    const { calls } = run([IMAGE, COMMIT]);
    expect(calls.some((call) => call.startsWith("run ") && call.endsWith(IMAGE))).toBe(true);
    expect(calls[calls.length - 1]).toMatch(/^rm -f /);
  });

  test("fails when the container never answers, and still removes it", () => {
    const { status, output, calls } = run([IMAGE, COMMIT], { answer: "none" });
    expect(status).not.toBe(0);
    expect(output).toMatch(/did not answer/);
    expect(calls.filter((call) => call.startsWith("exec "))).toHaveLength(2);
    expect(calls[calls.length - 1]).toMatch(/^rm -f /);
  });

  test("fails when the image does not carry the commit it was built from", () => {
    const { status, output } = run([IMAGE, COMMIT], { label: "another-commit" });
    expect(status).not.toBe(0);
    expect(output).toMatch(/revision/);
  });

  test("refuses to run without an image name and a commit, before calling docker", () => {
    const { status, calls } = run([IMAGE]);
    expect(status).not.toBe(0);
    expect(calls).toEqual([]);
  });

  test("publishes nothing: no login and no push", () => {
    const { calls } = run([IMAGE, COMMIT]);
    expect(calls.some((call) => /^(login|push)\b/.test(call))).toBe(false);
  });
});
