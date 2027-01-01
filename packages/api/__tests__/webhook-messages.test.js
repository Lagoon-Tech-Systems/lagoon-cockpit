/**
 * What a webhook sends, and what happens when the receiver refuses it.
 *
 * Slack answers `no_text` to a body without `text`, and Discord refuses a body
 * without `content`. Every other receiver gets the event as JSON. Name
 * resolution and the network are the only things replaced.
 */
const Database = require("better-sqlite3");
const dns = require("dns");
const https = require("https");
const { EventEmitter } = require("events");
const webhooks = require("../src/system/webhooks");

const SLACK = "https://hooks.slack.com/services/T000/B000/secret-part";
const DISCORD = "https://discord.com/api/webhooks/123/secret-part";

const DOWN = {
  type: "container_state_change",
  containerId: "abc123",
  containerName: "db",
  previousState: "running",
  currentState: "exited",
};

let database;
let sent;
let answer;
let errorLog;

beforeEach(() => {
  database = new Database(":memory:");
  webhooks.init(database);
  sent = [];
  answer = 200;
  errorLog = jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(dns.promises, "lookup").mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  jest.spyOn(https, "request").mockImplementation((_options, onResponse) => {
    const req = new EventEmitter();
    req.write = (body) => sent.push(JSON.parse(body));
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = answer;
      res.resume = () => {};
      onResponse(res);
      res.emit("end");
    };
    return req;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  database.close();
});

async function fire(url, payload, event = "container.down") {
  await webhooks.createWebhook("ops", url, event);
  await webhooks.fireWebhooks(event, payload);
  expect(sent).toHaveLength(1);
  return sent[0];
}

describe("a Slack webhook", () => {
  test("gets the event as text", async () => {
    const body = await fire(SLACK, DOWN);

    expect(Object.keys(body)).toEqual(["text"]);
    expect(body.text).toContain("container.down");
    expect(body.text).toContain("containerName: db");
    expect(body.text).toContain("currentState: exited");
  });

  test("gets the three characters Slack reads as control characters escaped", async () => {
    const body = await fire(SLACK, { error: "<!channel> a & b" }, "uptime.down");

    expect(body.text).toContain("error: &lt;!channel&gt; a &amp; b");
  });
});

describe("a Discord webhook", () => {
  test.each([
    ["discord.com", DISCORD],
    ["the older discordapp.com", "https://discordapp.com/api/webhooks/123/secret-part"],
    ["the canary client", "https://canary.discord.com/api/webhooks/123/secret-part"],
    ["the ptb client", "https://ptb.discord.com/api/webhooks/123/secret-part"],
    ["a host typed in capitals", "https://Discord.com/api/webhooks/123/secret-part"],
  ])("gets the event as content on %s", async (_label, url) => {
    const body = await fire(url, DOWN);

    expect(body.content).toContain("container.down");
    expect(body.content).toContain("containerName: db");
  });

  test("cannot be made to mention anyone by a name or an error text", async () => {
    const body = await fire(DISCORD, { error: "@everyone" }, "uptime.down");

    expect(body.allowed_mentions).toEqual({ parse: [] });
  });

  test("stays within the 2000 characters Discord accepts", async () => {
    const body = await fire(DISCORD, { error: "x".repeat(5000) }, "uptime.down");

    expect(body.content.length).toBeLessThanOrEqual(2000);
  });
});

test("a message shows nested values, and leaves out the ones that are not set", async () => {
  const body = await fire(
    SLACK,
    { page_name: undefined, error: null, incident: { title: "Slow", status: "open" } },
    "status_page.update",
  );

  expect(body.text).toContain('incident: {"title":"Slow","status":"open"}');
  expect(body.text).not.toMatch(/page_name|error/);
});

describe("any other receiver", () => {
  test.each([
    ["n8n", "https://n8n.example.com/webhook/abc"],
    ["a Slack workflow, which reads named fields", "https://hooks.slack.com/triggers/T000/1/secret-part"],
    ["a host that only looks like Slack", "https://hooks.slack.com.example.com/services/T/B/x"],
    ["a host that only looks like Discord", "https://notdiscord.com/api/webhooks/1/x"],
  ])("still gets the event as JSON: %s", async (_label, url) => {
    const body = await fire(url, DOWN);

    expect(body).toEqual({ event: "container.down", timestamp: expect.any(String), data: DOWN });
  });
});

describe("the answer", () => {
  test.each([302, 400, 404, 500])("is logged when it is %i, without the secret address", async (status) => {
    answer = status;
    await fire(SLACK, DOWN);

    const logged = errorLog.mock.calls.flat().join("\n");
    expect(logged).toContain("ops");
    expect(logged).toContain(String(status));
    expect(logged).not.toContain("secret-part");
  });

  test.each([200, 204])("is not logged when it is %i", async (status) => {
    answer = status;
    await fire(DISCORD, DOWN);

    expect(errorLog).not.toHaveBeenCalled();
  });

  test("of one refusing receiver does not stop the next one", async () => {
    answer = 400;
    await webhooks.createWebhook("first", SLACK);
    await webhooks.createWebhook("second", DISCORD);
    await webhooks.fireWebhooks("container.down", DOWN);

    expect(sent).toHaveLength(2);
  });
});
