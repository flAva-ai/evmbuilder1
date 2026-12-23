import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/server/flows-service";
import { jsonError, readJson, withMetered } from "@/server/http";
import { submitVerification } from "@/server/explorer-verify";
import { parseTarget, str } from "./target";

export const runtime = "nodejs";

export const POST = (req: NextRequest) =>
  withMetered(req, "explorer_verify", async ({ meta }) => {
    try {
      const b = (await readJson(req)) as Record<string, unknown>;
      const target = parseTarget(b);
      meta.provider = target.provider;
      meta.chainId = target.chainId;
      const address = str(b.address, 42);
      const code = str(b.code, 200_000);
      const contractName = str(b.contractName, 120);
      const args = str(b.constructorArgs, 20_000) ?? "";
      if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) throw new HttpError(400, "Enter the contract address (0x followed by 40 hex characters).");
      if (!code || !contractName) throw new HttpError(400, "Missing contract code.");
      if (args && !/^(0x)?([0-9a-fA-F]{2})*$/.test(args)) throw new HttpError(400, "Constructor arguments must be hex.");
      return NextResponse.json(await submitVerification({ ...target, address, code, contractName, constructorArgs: args }));
    } catch (e) {
      return jsonError(e);
    }
  });
