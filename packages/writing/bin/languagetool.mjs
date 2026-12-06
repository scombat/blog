#!/usr/bin/env node
// pnpm languagetool:start | languagetool:stop — a local LanguageTool server for
// `pnpm check:grammar`, built from the official artifacts on Maven Central
// (packages/writing/languagetool/pom.xml). Needs Java 17+ and Maven; the GitHub
// runners have both. Listens on LANGUAGETOOL_PORT (default 8081).
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../languagetool/", import.meta.url));
const TARGET = `${DIR}target/`;
const PID_FILE = `${TARGET}server.pid`;
const port = process.env.LANGUAGETOOL_PORT ?? "8081";
const url = `http://localhost:${port}`;

async function ready() {
  try {
    return (await fetch(`${url}/v2/languages`)).ok;
  } catch {
    return false;
  }
}

async function start() {
  if (await ready()) {
    console.log(`LanguageTool already listening on ${url}.`);
    return;
  }
  mkdirSync(TARGET, { recursive: true });
  const classpathFile = `${TARGET}classpath.txt`;
  try {
    execFileSync(
      "mvn",
      [
        "-q",
        "-B",
        "dependency:build-classpath",
        `-Dmdep.outputFile=${classpathFile}`,
      ],
      { cwd: DIR, stdio: "inherit" },
    );
  } catch (error) {
    if (error.code === "ENOENT") {
      console.error(
        "Maven is not installed (and Java 17+ is needed): see packages/writing/README.md.",
      );
      process.exit(1);
    }
    throw error;
  }
  const log = openSync(`${TARGET}server.log`, "a");
  const server = spawn(
    "java",
    [
      "-cp",
      readFileSync(classpathFile, "utf8").trim(),
      "org.languagetool.server.HTTPServer",
      "--port",
      port,
    ],
    { detached: true, stdio: ["ignore", log, log] },
  );
  server.unref();
  writeFileSync(PID_FILE, String(server.pid));
  for (let i = 0; i < 90; i++) {
    if (await ready()) {
      console.log(
        `LanguageTool listening on ${url} (log: ${TARGET}server.log).`,
      );
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.error(`LanguageTool did not start: see ${TARGET}server.log.`);
  process.exit(1);
}

function stop() {
  if (!existsSync(PID_FILE)) {
    console.log("No LanguageTool server started by this tool.");
    return;
  }
  try {
    process.kill(Number(readFileSync(PID_FILE, "utf8")));
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
  rmSync(PID_FILE);
  console.log("LanguageTool stopped.");
}

const command = process.argv[2];
if (command === "start") await start();
else if (command === "stop") stop();
else {
  console.error("Usage: node bin/languagetool.mjs start|stop");
  process.exit(1);
}
