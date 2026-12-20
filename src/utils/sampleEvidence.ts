import type { SampleEvidenceItem } from '../types/forensics';
import syntheticPortraitImg from '../assets/images/sample_synthetic_portrait_1796798034962.jpg';
import editorialSceneImg from '../assets/images/sample_editorial_scene_1796798035501.jpg';

/**
 * Deterministic built-in sample evidence items for instant classroom demos
 * and CBSE viva walkthroughs. Loading a sample populates real input evidence
 * that is sent to VisionAI on scan—no verdicts are hardcoded.
 */
export const SAMPLE_EVIDENCE_ITEMS: SampleEvidenceItem[] = [
  {
    id: 'sample-synthetic-art',
    label: 'Synthetic Owl Artwork',
    modality: 'image',
    description: 'Surreal clockwork owl illustration for visual artifact inspection',
    fileName: 'synthetic_owl.jpg',
    mimeType: 'image/jpeg',
    assetUrl: syntheticPortraitImg,
  },
  {
    id: 'sample-classroom-scene',
    label: 'Science Desk Scene',
    modality: 'image',
    description: 'Classroom bench scene with notebook handwriting & glass reflections',
    fileName: 'science_desk.jpg',
    mimeType: 'image/jpeg',
    assetUrl: editorialSceneImg,
  },
  {
    id: 'sample-ai-essay',
    label: 'Uniform LLM Essay',
    modality: 'text',
    description: 'Structured text sample exhibiting uniform sentence cadence & transitions',
    fileName: 'llm_essay.txt',
    mimeType: 'text/plain',
    textContent: `In today's rapidly evolving global landscape, the transition toward renewable energy stands as a pivotal cornerstone of sustainable development. Furthermore, solar and wind technologies have demonstrated remarkable advancements in efficiency and cost-effectiveness over the past decade. Moreover, governments and private enterprises alike are increasingly recognizing the imperative need to decarbonize industrial infrastructure. Consequently, strategic investments in grid modernization and battery storage will play an indispensable role in ensuring energy security for future generations. Ultimately, fostering international collaboration remains essential to achieving long-term climate resilience and equitable economic growth.`,
  },
  {
    id: 'sample-human-notes',
    label: 'Student Lab Notes',
    modality: 'text',
    description: 'Organic field observations with varied sentence rhythm & specific flaws',
    fileName: 'lab_notes.txt',
    mimeType: 'text/plain',
    textContent: `Tried three runs on the brass bob today—first two were useless because the clamp kept slipping on the retort stand! After tightening the screw with pliers, we clocked 10 oscillations at 14.2s, 14.4s, and 14.1s for L = 50 cm. Still noticed slight sideways wobble near swing 7, probably from my hand release. Need to repeat 70 cm tomorrow before Ma'am checks the practical file.`,
  },
];
