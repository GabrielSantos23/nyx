import React, { useState, useEffect, useRef } from "react";
import {
  Mic,
  Speaker,
  Info,
  Globe,
} from "lucide-react";
import { CustomSelect } from "./CustomSelect";
import TranscriptionSettings from "./TranscriptionSettings";

// CustomSelect lists devices, so plain choices borrow their shape.
const option = (deviceId: string, label: string) =>
  ({ deviceId, label }) as MediaDeviceInfo;

const languageOptions = [
  option("en-US", "English (US)"),
  option("en-GB", "English (UK)"),
  option("pt-BR", "Português (BR)"),
  option("es-ES", "Español (España)"),
  option("es-US", "Español (Latinoamérica)"),
  option("fr-FR", "Français"),
  option("de-DE", "Deutsch"),
  option("it-IT", "Italiano"),
  option("ja-JP", "日本語"),
  option("ko-KR", "한국어"),
];

// Google cannot do this one.
const mixedLanguages = option("multi", "Mixed languages (detects each one)");

const outputLanguageOptions = [
  option("", "Same as the conversation"),
  ...[
    "English",
    "Português do Brasil",
    "Español",
    "Français",
    "Deutsch",
    "Italiano",
    "日本語",
    "한국어",
    "中文",
    "हिन्दी",
    "Русский",
    "Nederlands",
    "Polski",
    "Türkçe",
  ].map((name) => option(name, name)),
];

const sttProviderOptions = [
  option("both", "Microphone and system audio"),
  option("web", "Microphone only"),
  option("google", "System audio only"),
];

const SOURCE_HINTS = {
  both: "Hears you and the other side, and labels who said what.",
  web: "Hears only your microphone.",
  google: "Hears only what your computer plays, like the other side of a call.",
};

export const AudioSettings: React.FC = () => {
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedInput, setSelectedInput] = useState("");
  const [selectedOutput, setSelectedOutput] = useState("");
  const [micLevel, setMicLevel] = useState(0);

  const [selectedLanguage, setSelectedLanguage] = useState<string>("");
  const [outputLanguage, setOutputLanguage] = useState("");
  const [sttProvider, setSTTProvider] = useState<"both" | "web" | "google">(
    "both",
  );
  const [sttStatus, setSTTStatus] = useState<NyxSTTStatus | null>(null);

  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    const loadLanguage = async () => {
      if (window.electronAPI?.getLanguage) {
        const lang = await window.electronAPI.getLanguage();
        setSelectedLanguage(lang);
      }
      setOutputLanguage(await window.electronAPI.getOutputLanguage());
    };
    loadLanguage();
  }, []);

  useEffect(() => {
    const loadSTTSettings = async () => {
      if (window.electronAPI?.getSTTProvider) {
        const provider = await window.electronAPI.getSTTProvider();
        setSTTProvider(provider);
      }
      setSTTStatus(await window.electronAPI.getSTTStatus());
    };
    loadSTTSettings();
    return window.electronAPI.onSTTStatusChanged(setSTTStatus);
  }, []);

  const handleLanguageChange = async (lang: string) => {
    setSelectedLanguage(lang);
    if (window.electronAPI?.setLanguage) {
      await window.electronAPI.setLanguage(lang);
    }
  };

  const handleSTTProviderChange = async (provider: string) => {
    const p = provider as "both" | "web" | "google";
    setSTTProvider(p);
    if (window.electronAPI?.setSTTProvider) {
      await window.electronAPI.setSTTProvider(p);
    }
  };

  useEffect(() => {
    const loadDevices = async () => {
      try {
        // Device names only show after the mic was opened once.
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());

        const devices = await navigator.mediaDevices.enumerateDevices();

        const inputs = devices.filter((d) => d.kind === "audioinput");
        const outputs = devices.filter((d) => d.kind === "audiooutput");

        setInputDevices(inputs);
        setOutputDevices(outputs);

        const savedInput = localStorage.getItem("preferredInputDeviceId");
        const savedOutput = localStorage.getItem("preferredOutputDeviceId");

        if (savedInput && inputs.find((d) => d.deviceId === savedInput)) {
          setSelectedInput(savedInput);
        } else if (inputs.length > 0 && !selectedInput) {
          setSelectedInput(inputs[0].deviceId);
        }

        if (savedOutput && outputs.find((d) => d.deviceId === savedOutput)) {
          setSelectedOutput(savedOutput);
        } else if (outputs.length > 0 && !selectedOutput) {
          setSelectedOutput(outputs[0].deviceId);
        }
      } catch (e) {
        console.error("Error loading devices:", e);
      }
    };
    loadDevices();

  }, [selectedInput, selectedOutput]);

  useEffect(() => {
    let mounted = true;

    const startAudio = async () => {
      try {
        if (audioContextRef.current) {
          audioContextRef.current.close();
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: selectedInput ? { exact: selectedInput } : undefined,
          },
        });

        if (!mounted) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;

        const audioContext = new (
          window.AudioContext ||
          (
            window as typeof window & {
              webkitAudioContext: typeof AudioContext;
            }
          ).webkitAudioContext
        )();
        const analyser = audioContext.createAnalyser();
        const source = audioContext.createMediaStreamSource(stream);

        analyser.fftSize = 256;
        source.connect(analyser);

        audioContextRef.current = audioContext;
        analyserRef.current = analyser;
        sourceRef.current = source;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        let smoothLevel = 0;

        const updateLevel = () => {
          if (!mounted || !analyserRef.current) return;
          analyserRef.current.getByteTimeDomainData(dataArray);

          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const value = (dataArray[i] - 128) / 128;
            sum += value * value;
          }

          const rms = Math.sqrt(sum / dataArray.length);
          const db = 20 * Math.log10(rms);
          const targetLevel = Math.max(0, Math.min(100, (db + 60) * 2));

          if (targetLevel > smoothLevel) {
            smoothLevel = smoothLevel * 0.7 + targetLevel * 0.3;
          } else {
            smoothLevel = smoothLevel * 0.95 + targetLevel * 0.05;
          }

          setMicLevel(smoothLevel);

          rafRef.current = requestAnimationFrame(updateLevel);
        };

        updateLevel();
      } catch (error) {
        console.error("Error accessing microphone:", error);
        setMicLevel(0);
      }
    };

    startAudio();

    return () => {
      mounted = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (sourceRef.current) sourceRef.current.disconnect();
      if (audioContextRef.current) {
        audioContextRef.current.close();
        audioContextRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      setMicLevel(0);
    };
  }, [selectedInput]);

  return (
    <div className="space-y-6 animated fadeIn">
      <div>
        <h3 className="text-lg font-bold text-text-primary mb-2">
          Audio Configuration
        </h3>
        <p className="text-xs text-text-secondary mb-6">
          Choose what Nyx hears and the languages it uses.
        </p>

        <div className="space-y-6">
          <div>
            <CustomSelect
              label="Spoken language"
              icon={<Mic size={16} />}
              value={selectedLanguage}
              options={
                sttStatus?.engine === "google"
                  ? languageOptions
                  : [...languageOptions, mixedLanguages]
              }
              onChange={handleLanguageChange}
              placeholder="Select Language"
            />

            <div className="flex gap-2 items-center mt-2 px-1">
              <Info size={14} className="text-text-secondary shrink-0" />
              <p className="text-xs text-text-secondary">
                The language people speak in your sessions.
              </p>
            </div>
          </div>

          <CustomSelect
            label="Answer language"
            icon={<Globe size={16} />}
            value={outputLanguage}
            options={outputLanguageOptions}
            onChange={(language) => {
              setOutputLanguage(language);
              void window.electronAPI.setOutputLanguage(language);
            }}
          />

          <div className="h-px bg-border-subtle" />

          <div>
            <CustomSelect
              label="What Nyx listens to"
              icon={<Speaker size={16} />}
              value={sttProvider}
              options={sttProviderOptions}
              onChange={handleSTTProviderChange}
              placeholder="Select a source"
            />

            <div className="flex gap-2 items-center mt-2 px-1">
              <Info size={14} className="text-text-secondary shrink-0" />
              <p className="text-xs text-text-secondary">
                {SOURCE_HINTS[sttProvider]}
              </p>
            </div>
          </div>

          {sttStatus && <TranscriptionSettings status={sttStatus} />}

          <div className="h-px bg-border-subtle" />

          <div className="space-y-4">
            <CustomSelect
              label="Input Device"
              icon={<Mic size={16} />}
              value={selectedInput}
              options={inputDevices}
              onChange={(id) => {
                setSelectedInput(id);
                localStorage.setItem("preferredInputDeviceId", id);
              }}
              placeholder="Default Microphone"
            />

            <div>
              <div className="flex justify-between text-xs text-text-secondary mb-2 px-1">
                <span>Input Level</span>
              </div>
              <div className="h-1.5 bg-bg-input rounded-full overflow-hidden">
                <div
                  className="h-full bg-green-500 transition-all duration-100 ease-out"
                  style={{ width: `${micLevel}%` }}
                />
              </div>
            </div>

            <div className="h-px bg-border-subtle my-4" />

            <CustomSelect
              label="Output Device"
              icon={<Speaker size={16} />}
              value={selectedOutput}
              options={outputDevices}
              onChange={(id) => {
                setSelectedOutput(id);
                localStorage.setItem("preferredOutputDeviceId", id);
              }}
              placeholder="Default Speakers"
            />

            <div className="flex justify-end">
              <button
                onClick={() => {
                  const audio = new Audio(
                    "https://assets.mixkit.co/active_storage/sfx/2568/2568-preview.mp3",
                  );
                  // @ts-ignore
                  if (selectedOutput && audio.setSinkId) {
                    // @ts-ignore
                    audio
                      .setSinkId(selectedOutput)
                      .catch((e: unknown) =>
                        console.error("Error setting sink", e),
                      );
                  }
                  audio
                    .play()
                    .catch((e) => console.error("Error playing test sound", e));
                }}
                className="text-xs bg-bg-input hover:bg-bg-elevated text-text-primary px-3 py-1.5 rounded-md transition-colors flex items-center gap-2"
              >
                <Speaker size={12} /> Test Sound
              </button>
            </div>

            <div className="h-px bg-border-subtle my-4" />
          </div>
        </div>
      </div>
    </div>
  );
};
