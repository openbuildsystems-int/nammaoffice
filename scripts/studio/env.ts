import nextEnv from "@next/env";
nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

// Local renderer environment is ignored by Git and never included in a build.
import { existsSync } from "node:fs";
import path from "node:path";
const rendererPython=path.resolve(".local/proposal-venv/bin/python");
if(!process.env.CMS_PROPOSAL_PYTHON && existsSync(rendererPython))process.env.CMS_PROPOSAL_PYTHON=rendererPython;
