export interface MetricExplainerInfo {
  id: string;
  label: string;
  title: string;
  summary: string;
  tip: string;
}

export const METRIC_EXPLAINERS: Record<string, MetricExplainerInfo> = {
  ela: {
    id: 'ela',
    label: 'ELA',
    title: 'Error Level Analysis (ELA)',
    summary:
      'Re-saves an image at a known JPEG quality and highlights which regions change differently.',
    tip: 'Brighter isolated patches can mean an area was pasted, retouched, or generated separately.',
  },
  noiseprint: {
    id: 'noiseprint',
    label: 'Noiseprint',
    title: 'Sensor Noiseprint Residual',
    summary:
      'Extracts the tiny invisible grain left behind by real camera sensors after removing shapes and colors.',
    tip: 'Real photos usually have natural, slightly uneven grain; AI renders often look too smooth or uniform.',
  },
  fft: {
    id: 'fft',
    label: '2D FFT',
    title: '2D Frequency Spectrum (FFT)',
    summary:
      'Breaks pixel patterns into repeating waves to reveal hidden grid artifacts created by AI upsamplers.',
    tip: 'Unusual bright dots or sharp high-frequency cutoffs can be a fingerprint of synthetic generation.',
  },
  layer1a: {
    id: 'layer1a',
    label: 'Layer 1A',
    title: 'Local Signal DSP / FFT',
    summary:
      'Fast math checks run directly on your device measuring smoothness, color noise, and frequency patterns.',
    tip: 'Higher percentages suggest smoother or more periodic textures commonly seen in AI images.',
  },
  layer1b: {
    id: 'layer1b',
    label: 'Layer 1B',
    title: 'In-Browser Neural ViT',
    summary:
      'A lightweight Vision Transformer model that scores image tiles locally inside your browser.',
    tip: 'Helps catch visual realism cues before the cloud deep-pass even starts.',
  },
  layer2: {
    id: 'layer2',
    label: 'Layer 2',
    title: 'High-Res Examiner Pass',
    summary:
      'Inspects full-context framing plus zoomed 1:1 crops for anatomy, lighting, reflections, and edge artifacts.',
    tip: 'Best at spotting subtle hands, text, shadow direction, and background inconsistencies.',
  },
  layer3: {
    id: 'layer3',
    label: 'Layer 3',
    title: 'Adversarial Defense Audit',
    summary:
      'Challenges the initial verdict by checking alternative explanations like heavy compression, filters, or editing.',
    tip: 'Prevents jumping to conclusions on heavily compressed social-media screenshots.',
  },
};
