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
      text: "Every connection between layers carries a tunable weight, and each neuron adds a bias before passing the weighted sum through an activation function like sigmoid or ReLU.",
      start: 73.2,
    },
    {
      text: "Learning simply means finding the right configuration of weights and biases using training data so the network generalizes cleanly to unseen handwritten digits.",
      start: 92.5,
    },
  ],
};
