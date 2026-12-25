import WebSocket from "ws";
import { getBackendUrl } from "../backend";
import { SocketSTT } from "./SocketSTT";

/** Google Cloud Speech, through the local backend. */
export class BackendSTT extends SocketSTT {
  protected async connect(): Promise<WebSocket> {
    return new WebSocket(await getBackendUrl());
  }

  protected onOpen(ws: WebSocket): void {
    // Google has no mixed-language option.
    const language = this.language === "multi" ? "en-US" : this.language;
    ws.send(JSON.stringify({ type: "start", language }));
  }

  protected onMessage(msg: any): void {
    if (msg.type === "transcript") this.emitTranscript(msg.text, msg.isFinal);
    else if (msg.type === "error") {
      if (msg.fatal) this.fail(msg.message);
      else this.emit("error", new Error(msg.message));
    }
  }
}
