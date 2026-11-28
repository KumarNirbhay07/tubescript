import type { TranscriptResponse } from "@/types/transcript";

export const SAMPLE_TRANSCRIPT_DATA: TranscriptResponse = {
  video_id: "aircAruvnKk",
  title: "But what is a neural network? | Deep learning chapter 1",
  channel_name: "3Blue1Brown",
  thumbnail_url: "https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg",
  language: "English",
  language_code: "en",
  is_generated: false,
  source_engine: "sample-demo",
  cached: false,
  available_languages: [
    {
      language: "English",
      language_code: "en",
      is_generated: false,
      is_translatable: true,
    },
  ],
  translation_languages: [
    { language: "Hindi", language_code: "hi" },
    { language: "Spanish", language_code: "es" },
    { language: "French", language_code: "fr" },
    { language: "German", language_code: "de" },
    { language: "Japanese", language_code: "ja" },
  ],
  segments: [
    {
      text: "This is a three. It is sloppily written and rendered at an extremely low resolution of 28 by 28 pixels, yet your brain has no trouble recognizing it as a three.",
      start: 0.0,
      duration: 9.2,
    },
    {
      text: "Wait a second—it is actually pretty amazing how effortlessly the visual cortex recognizes handwritten digits despite wildly different pixel patterns.",
      start: 9.2,
      duration: 8.5,
    },
    {
      text: "If you tried to write a traditional rule-based computer program that takes a grid of 784 pixel values and outputs which digit it is, the problem quickly becomes intractable.",
      start: 18.0,
      duration: 10.4,
    },
    {
      text: "That challenge is the motivating problem for multilayer perceptrons, the classic architecture behind artificial neural networks.",
      start: 28.6,
      duration: 8.1,
    },
    {
      text: "Each neuron holds a number between zero and one, called its activation, representing how strongly a specific visual feature is present.",
      start: 37.0,
      duration: 8.8,
    },
    {
      text: "In our 28 by 28 image example, the input layer consists of 784 neurons whose activations correspond to grayscale pixel intensities.",
      start: 46.2,
      duration: 8.5,
    },
    {
      text: "The final output layer has ten neurons representing digits zero through nine, where the brightest neuron indicates the network's prediction.",
      start: 55.0,
      duration: 8.2,
    },
    {
      text: "Between input and output sit hidden layers that learn hierarchical abstractions—first detecting small edges, then combining edges into loops and lines.",
      start: 63.5,
      duration: 9.4,
    },
    {
      text: "Every connection between layers carries a tunable weight, and each neuron adds a bias before passing the weighted sum through an activation function like sigmoid or ReLU.",
      start: 73.2,
      duration: 10.1,
    },
    {
      text: "In total, even this tiny four-layer network has thirteen thousand weights and biases that determine its exact mathematical behavior.",
      start: 83.6,
      duration: 8.6,
    },
    {
      text: "Learning simply means finding the right configuration of weights and biases using training data so the network generalizes cleanly to unseen handwritten digits.",
      start: 92.5,
      duration: 9.5,
    },
  ],
  paragraph_text:
    "This is a three. It is sloppily written and rendered at an extremely low resolution of 28 by 28 pixels, yet your brain has no trouble recognizing it as a three. Wait a second—it is actually pretty amazing how effortlessly the visual cortex recognizes handwritten digits despite wildly different pixel patterns. If you tried to write a traditional rule-based computer program that takes a grid of 784 pixel values and outputs which digit it is, the problem quickly becomes intractable.\n\nThat challenge is the motivating problem for multilayer perceptrons, the classic architecture behind artificial neural networks. Each neuron holds a number between zero and one, called its activation, representing how strongly a specific visual feature is present. In our 28 by 28 image example, the input layer consists of 784 neurons whose activations correspond to grayscale pixel intensities.\n\nThe final output layer has ten neurons representing digits zero through nine, where the brightest neuron indicates the network's prediction. Between input and output sit hidden layers that learn hierarchical abstractions—first detecting small edges, then combining edges into loops and lines. Every connection between layers carries a tunable weight, and each neuron adds a bias before passing the weighted sum through an activation function like sigmoid or ReLU.\n\nIn total, even this tiny four-layer network has thirteen thousand weights and biases that determine its exact mathematical behavior. Learning simply means finding the right configuration of weights and biases using training data so the network generalizes cleanly to unseen handwritten digits.",
  word_count: 233,
  estimated_reading_time_minutes: 1.2,
  duration_seconds: 102.0,
  speaking_pace_wpm: 137,
  top_keywords: [
    "neuron",
    "digits",
    "network",
    "layers",
    "weights",
    "activations",
    "pixels",
    "handwritten",
    "biases",
    "hidden",
  ],
  key_takeaways: [
    {
      text: "If you tried to write a traditional rule-based computer program that takes a grid of 784 pixel values and outputs which digit it is, the problem quickly becomes intractable.",
      start: 18.0,
    },
    {
      text: "Each neuron holds a number between zero and one, called its activation, representing how strongly a specific visual feature is present.",
      start: 37.0,
    },
    {
      text: "In our 28 by 28 image example, the input layer consists of 784 neurons whose activations correspond to grayscale pixel intensities.",
      start: 46.2,
    },
    {
      text: "Between input and output sit hidden layers that learn hierarchical abstractions—first detecting small edges, then combining edges into loops and lines.",
      start: 63.5,
    },
    {
      text: "Learning simply means finding the right configuration of weights and biases using training data so the network generalizes cleanly to unseen handwritten digits.",
      start: 92.5,
    },
  ],
  chapter_source: "auto",
  auto_chapters: [
    {
      title: "Digits, Pixels & Vision",
      start_time: 0.0,
      end_time: 28.6,
      summary_snippet:
        "This is a three. It is sloppily written and rendered at an extremely low resolution of 28 by 28 pixels, yet your brain has no trouble recognizing it as a three.",
      segment_indices: [0, 1, 2],
    },
    {
      title: "Neurons & Input Layer",
      start_time: 28.6,
      end_time: 55.0,
      summary_snippet:
        "That challenge is the motivating problem for multilayer perceptrons, the classic architecture behind artificial neural networks.",
      segment_indices: [3, 4, 5],
    },
    {
      title: "Hidden Layers & Edges",
      start_time: 55.0,
      end_time: 73.2,
      summary_snippet:
        "The final output layer has ten neurons representing digits zero through nine, where the brightest neuron indicates the network's prediction.",
      segment_indices: [6, 7],
    },
    {
      title: "Weights, Biases & Learning",
      start_time: 73.2,
      end_time: 102.0,
      summary_snippet:
        "Every connection between layers carries a tunable weight, and each neuron adds a bias before passing the weighted sum through an activation function.",
      segment_indices: [8, 9, 10],
    },
  ],
  study_radar: {
    tech_entities: [
      { term: "Neuron", category: "cs_math", count: 3, first_timestamp: 37.0, timestamps: [37.0, 46.2, 73.2] },
      { term: "Weights", category: "cs_math", count: 2, first_timestamp: 73.2, timestamps: [73.2, 83.6] },
      { term: "Biases", category: "cs_math", count: 2, first_timestamp: 83.6, timestamps: [83.6, 92.5] },
      { term: "Multilayer Perceptron", category: "cs_math", count: 1, first_timestamp: 28.6, timestamps: [28.6] },
      { term: "Hidden Layers", category: "cs_math", count: 1, first_timestamp: 63.5, timestamps: [63.5] },
      { term: "Sigmoid", category: "algorithm", count: 1, first_timestamp: 73.2, timestamps: [73.2] },
      { term: "ReLU", category: "algorithm", count: 1, first_timestamp: 73.2, timestamps: [73.2] },
    ],
    definitions_and_rules: [
      {
        text: "Each neuron holds a number between zero and one, called its activation, representing how strongly a specific visual feature is present.",
        start: 37.0,
        tag: "Concept",
      },
      {
        text: "Learning simply means finding the right configuration of weights and biases using training data so the network generalizes cleanly to unseen handwritten digits.",
        start: 92.5,
        tag: "Explanation",
      },
    ],
    metrics_and_facts: [
      {
        text: "It is sloppily written and rendered at an extremely low resolution of 28 by 28 pixels, yet your brain has no trouble recognizing it as a three.",
        start: 0.0,
        tag: "Metric",
      },
      {
        text: "In our 28 by 28 image example, the input layer consists of 784 neurons whose activations correspond to grayscale pixel intensities.",
        start: 46.2,
        tag: "Metric",
      },
    ],
    questions_raised: [
      {
        text: "What happens if you try to write a traditional rule-based program for 784 pixels?",
        start: 18.0,
        tag: "Question",
      },
    ],
  },
  vocabulary_richness: 61.4,
  analytics_timeline: Array.from({ length: 24 }, (_, idx) => {
    const startSec = Number(((idx * 102) / 24).toFixed(2));
    const endSec = Number((((idx + 1) * 102) / 24).toFixed(2));
    const topics = [
      "Pixels", "Handwritten", "Digits", "Cortex", "Program", "Intractable",
      "Perceptrons", "Networks", "Neuron", "Activation", "Feature", "Input",
      "Grayscale", "Output", "Prediction", "Hidden", "Layers", "Edges",
      "Weights", "Sigmoid", "ReLU", "Biases", "Training", "Generalizes",
    ];
    return {
      start_sec: startSec,
      end_sec: endSec,
      wpm: 120 + ((idx * 17) % 65),
      density_score: 40 + ((idx * 23) % 61),
      dominant_topic: topics[idx],
    };
  }),
};

const SAMPLE_HI_LINES = [
  "यह एक तीन है। इसे बहुत कम रिज़ॉल्यूशन 28×28 पिक्सेल पर लिखा गया है, फिर भी आपका दिमाग इसे आसानी से पहचान लेता है।",
  "ज़रा सोचिए—हमारा विज़ुअल कॉर्टेक्स अलग-अलग पिक्सेल पैटर्न के बावजूद हस्तलिखित अंकों को सहजता से पहचान लेता है।",
  "यदि आप 784 पिक्सेल मानों से अंक पहचानने का पारंपरिक नियम-आधारित प्रोग्राम लिखें, तो समस्या अत्यंत जटिल हो जाती है।",
  "यही चुनौती मल्टीलेयर परसेप्ट्रॉन और कृत्रिम न्यूरल नेटवर्क के पीछे की मुख्य प्रेरणा है।",
  "प्रत्येक न्यूरॉन शून्य से एक के बीच एक संख्या रखता है, जिसे उसका एक्टिवेशन कहा जाता है।",
  "हमारे 28×28 छवि उदाहरण में, इनपुट लेयर में 784 न्यूरॉन होते हैं जो ग्रेस्केल पिक्सेल तीव्रता दर्शाते हैं।",
  "अंतिम आउटपुट लेयर में शून्य से नौ अंकों के लिए दस न्यूरॉन होते हैं; सबसे उज्ज्वल न्यूरॉन नेटवर्क की भविष्यवाणी है।",
  "इनपुट और आउटपुट के बीच हिडन लेयर्स होती हैं जो पहले किनारों और फिर लूप व रेखाओं को पहचानना सीखती हैं।",
  "लेयर्स के बीच हर कनेक्शन में एक ट्यून करने योग्य वेट होता है, और प्रत्येक न्यूरॉन सिग्मॉइड या ReLU से पहले बायस जोड़ता है।",
  "कुल मिलाकर, इस छोटे चार-लेयर नेटवर्क में भी तेरह हज़ार वेट और बायस होते हैं जो इसके व्यवहार को तय करते हैं।",
  "सीखने का अर्थ डेटा के माध्यम से वेट और बायस का सही संयोजन खोजना है ताकि मॉडल नए अंकों पर सटीक काम करे।",
];

const SAMPLE_ES_LINES = [
  "Esto es un tres. Está escrito con poca precisión a una resolución de 28 por 28 píxeles, pero tu cerebro lo reconoce sin problemas.",
  "Es realmente sorprendente cómo la corteza visual reconoce dígitos escritos a mano a pesar de patrones de píxeles muy distintos.",
  "Si intentaras escribir un programa tradicional basado en reglas para 784 píxeles, el problema se volvería intratable.",
  "Ese desafío motiva el perceptrón multicapa, la arquitectura clásica detrás de las redes neuronales artificiales.",
  "Cada neurona almacena un número entre cero y uno llamado activación, que indica la presencia de una característica visual.",
  "En nuestra imagen de 28 por 28, la capa de entrada tiene 784 neuronas correspondientes a la intensidad de cada píxel.",
  "La capa de salida final tiene diez neuronas para los dígitos del cero al nueve; la más brillante indica la predicción.",
  "Entre entrada y salida hay capas ocultas que aprenden abstracciones jerárquicas: primero bordes, luego bucles y líneas.",
  "Cada conexión tiene un peso ajustable y cada neurona suma un sesgo antes de aplicar una función de activación como sigmoide o ReLU.",
  "En total, incluso esta pequeña red de cuatro capas posee trece mil pesos y sesgos que definen su comportamiento matemático.",
  "Aprender significa encontrar la configuración adecuada de pesos y sesgos con datos de entrenamiento para generalizar bien.",
];

export function buildSampleTranslatedResponse(
  base: TranscriptResponse,
  targetLang: string
): TranscriptResponse {
  const code = targetLang.toLowerCase();
  const isSpanish = code.startsWith("es");
  const lines = isSpanish ? SAMPLE_ES_LINES : SAMPLE_HI_LINES;
  const langName = isSpanish ? "Spanish" : code.startsWith("hi") ? "Hindi" : targetLang.toUpperCase();

  return {
    ...base,
    translated_language: langName,
    translated_language_code: targetLang,
    translation_error: null,
    translated_segments: base.segments.map((seg, idx) => ({
      ...seg,
      text: lines[idx] ?? `[${langName}] ${seg.text}`,
    })),
  };
}
