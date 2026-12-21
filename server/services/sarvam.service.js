/**
 * Sarvam AI Voice Service (STT + TTS)
 *
 * Uses Sarvam AI REST APIs with native Indian language support
 * (Hindi, Bhojpuri/hi-IN, English/en-IN, etc.).
 *
 * Reads SARVAM_API_KEY from environment variables.
 */

const SARVAM_BASE = 'https://api.sarvam.ai';

function getApiKey() {
  return (process.env.SARVAM_API_KEY || '').trim();
}

function isConfigured() {
  return Boolean(getApiKey());
}

/**
 * Transcribe audio buffer using Sarvam AI Speech-to-Text.
 * @param {Buffer} buffer
 * @param {string} filename
 * @param {string} mimeType
 * @param {string} languageCode e.g. 'unknown', 'hi-IN', 'en-IN'
 */
async function speechToText(buffer, filename = 'audio.webm', mimeType = 'audio/webm', languageCode = 'unknown') {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error('SARVAM_API_KEY is not configured.');
  }

  const formData = new FormData();
  const blob = new Blob([buffer], { type: mimeType || 'audio/webm' });
  formData.append('file', blob, filename || 'audio.webm');
  formData.append('model', 'saaras:v3');
  formData.append('language_code', languageCode || 'unknown');

  const res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
    },
    body: formData,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const errMsg = data?.error?.message || data?.message || `Sarvam STT failed (${res.status})`;
    throw new Error(errMsg);
  }

  return {
    transcript: (data?.transcript || '').trim(),
    languageCode: data?.language_code || languageCode || 'en-IN',
  };
}

/**
 * Convert text to speech audio (base64 WAV) using Sarvam AI Bulbul TTS.
 * @param {string} text
 * @param {string} languageCode e.g. 'en-IN', 'hi-IN'
 * @param {string} speaker e.g. 'anushka', 'abhilash', 'manisha', 'vidya', 'arya', 'karun', 'hitesh'
 */
async function textToSpeech(text, languageCode = 'en-IN', speaker = 'shubh') {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error('SARVAM_API_KEY is not configured.');
  }

  const cleanText = String(text || '')
    .replace(/\|[-: ]+\|/g, ' ')
    .replace(/\|/g, ', ')
    .replace(/[*_`#>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 480);

  if (!cleanText) {
    return { audioBase64: null };
  }

  const targetLang = ['hi-IN', 'en-IN', 'bn-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN', 'gu-IN'].includes(languageCode)
    ? languageCode
    : 'en-IN';

  const res = await fetch(`${SARVAM_BASE}/text-to-speech`, {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: cleanText,
      target_language_code: targetLang,
      speaker,
      model: 'bulbul:v3',
      pace: 1.0,
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const errMsg = data?.error?.message || data?.message || `Sarvam TTS failed (${res.status})`;
    throw new Error(errMsg);
  }

  const audioBase64 = Array.isArray(data?.audios) && data.audios.length > 0 ? data.audios[0] : null;
  return { audioBase64, languageCode: targetLang };
}

module.exports = {
  isConfigured,
  speechToText,
  textToSpeech,
};
