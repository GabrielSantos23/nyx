import { EventEmitter } from "events";
import { BrowserWindow, ipcMain, IpcMainEvent } from "electron";
import * as path from "node:path";

/** Records the microphone in a hidden window. Events: "data" (16 kHz PCM), "error". */
export class MicCapture extends EventEmitter {
  private win: BrowserWindow | null = null;

  start(): void {
    const win = new BrowserWindow({
      show: false,
      width: 1,
      height: 1,
      webPreferences: {
        nodeIntegration: true,
        contextIsolation: false,
        backgroundThrottling: false,
      },
    });
    this.win = win;
    ipcMain.on("mic-audio", this.onAudio);
    ipcMain.on("mic-error", this.onMicError);

    const devServer = process.env.VITE_DEV_SERVER_URL;
    if (devServer) win.loadURL(`${devServer}mic-capture.html`);
    else win.loadFile(path.join(__dirname, "../dist/mic-capture.html"));
  }

  stop(): void {
    ipcMain.removeListener("mic-audio", this.onAudio);
    ipcMain.removeListener("mic-error", this.onMicError);
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }

  private isMine(event: IpcMainEvent): boolean {
    return !!this.win && !this.win.isDestroyed() && event.sender === this.win.webContents;
  }

  private onAudio = (event: IpcMainEvent, data: ArrayBuffer) => {
    if (this.isMine(event)) this.emit("data", Buffer.from(data));
  };

  private onMicError = (event: IpcMainEvent, message: string) => {
    if (this.isMine(event)) this.emit("error", new Error(`Microphone: ${message}`));
  };
}
