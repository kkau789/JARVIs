import { SpeechRecognition } from "@capacitor-community/speech-recognition";
import { TextToSpeech } from "@capacitor-community/text-to-speech";
import { Capacitor } from "@capacitor/core";
if (Capacitor.isNativePlatform()) {
  window.JarvisNative = { SpeechRecognition, TextToSpeech };
}
