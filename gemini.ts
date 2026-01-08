
import { GoogleGenAI, Modality, Type } from "@google/genai";

function decode(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

export interface TranslationResponse {
  translatedText: string;
  detectedSourceLang: string;
}

export const translateText = async (text: string, from: string, to: string): Promise<TranslationResponse> => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  const isAuto = from === 'auto';
  
  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: isAuto 
      ? `Translate the following text to the language with code "${to}". Detect the source language and return JSON with keys "translatedText" and "detectedSourceLang". Text: ${text}`
      : `Translate the following text from "${from}" to "${to}". Return JSON with keys "translatedText" and "detectedSourceLang". Text: ${text}`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          translatedText: { type: Type.STRING },
          detectedSourceLang: { type: Type.STRING },
        },
        required: ["translatedText", "detectedSourceLang"],
      }
    }
  });

  try {
    const result = JSON.parse(response.text || '{}');
    return {
      translatedText: result.translatedText || '',
      detectedSourceLang: result.detectedSourceLang || from
    };
  } catch (e) {
    return { translatedText: response.text || '', detectedSourceLang: from };
  }
};

export const speakText = async (text: string, langCode: string) => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash-preview-tts",
    contents: [{ parts: [{ text: `Say clearly in ${langCode}: ${text}` }] }],
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: 'Kore' },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) throw new Error("No audio data received");

  const outputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
  const audioBuffer = await decodeAudioData(
    decode(base64Audio),
    outputAudioContext,
    24000,
    1,
  );
  
  const source = outputAudioContext.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(outputAudioContext.destination);
  source.start();
};
