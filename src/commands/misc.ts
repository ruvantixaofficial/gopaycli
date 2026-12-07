import ora from "ora";
import { GopayClient } from "../api/client.js";
import { requireSession } from "../utils/session.js";
import { printHeader, printKV, printJSON, printError } from "../utils/format.js";

export async function cmdCourierToken(asJson: boolean) {
  const session = requireSession();
  const client = new GopayClient(session, session.env);
  const spinner = asJson ? null : ora("Mengambil MQTT courier token...").start();

  try {
    const result = await client.getCourierToken();
    spinner?.stop();

    if (asJson) {
      printJSON(result);
      return;
    }

    printHeader("Courier Token (MQTT)");
    printKV("Broker host", result.broker.host);
    printKV("Broker port", result.broker.port);
    printKV("Expires in", `${result.expiry_in_sec}s`);
    printKV("Token", `...${result.token.slice(-20)}`);
    console.log();
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal mengambil courier token: ${err?.response?.data?.errors?.[0]?.message ?? err.message}`);
    process.exit(1);
  }
}

export async function cmdHomeScreen(asJson: boolean) {
  const session = requireSession();
  const client = new GopayClient(session, session.env);
  const spinner = asJson ? null : ora("Mengambil home screen BFF...").start();

  try {
    const result = await client.homeScreen();
    spinner?.stop();
    if (asJson) {
      printJSON(result);
      return;
    }
    printHeader("Home Screen BFF");
    console.log(JSON.stringify(result, null, 2));
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal: ${err?.response?.data?.errors?.[0]?.message ?? err.message}`);
    process.exit(1);
  }
}

export async function cmdRedBadges(asJson: boolean) {
  const session = requireSession();
  const client = new GopayClient(session, session.env);
  const spinner = asJson ? null : ora("Mengambil red badges...").start();

  try {
    const result = await client.redBadges();
    spinner?.stop();
    if (asJson) {
      printJSON(result);
      return;
    }
    printHeader("Red Badges");
    console.log(JSON.stringify(result, null, 2));
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal: ${err?.response?.data?.errors?.[0]?.message ?? err.message}`);
    process.exit(1);
  }
}
