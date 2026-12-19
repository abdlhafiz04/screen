import { MINDFULNESS_PHRASES } from './constants.js';

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function generateChallenge(type = 'math', difficulty = 1) {
  const safeDiff = Math.max(1, Math.min(3, Math.floor(difficulty)));

  if (type === 'phrase') {
    const phrase = MINDFULNESS_PHRASES[randInt(0, MINDFULNESS_PHRASES.length - 1)];
    return {
      type: 'phrase',
      prompt: 'Type the exact commitment statement below (case-sensitive):',
      display: phrase,
      expectedAnswer: phrase,
      hint: 'Slow down and read every word before typing.',
    };
  }

  if (type === 'breathing') {
    const durationSeconds = 20 + safeDiff * 15;
    return {
      type: 'breathing',
      prompt: `Complete a ${durationSeconds}-second box-breathing reset before unlocking.`,
      display: `${durationSeconds}s Guided Breath`,
      durationSeconds,
      expectedAnswer: 'BREATH_COMPLETE',
      hint: 'Inhale 4s • Hold 4s • Exhale 4s • Hold 4s',
    };
  }

  if (type === 'sequence') {
    const length = 5 + safeDiff;
    const digits = Array.from({ length }, () => randInt(1, 9)).join('-');
    return {
      type: 'sequence',
      prompt: 'Enter the exact reverse of this sequence (digits only, no hyphens):',
      display: digits,
      expectedAnswer: digits.split('-').reverse().join(''),
      hint: 'Example: 1-2-3 becomes 321',
    };
  }

  // Default: hard mental math
  const a = randInt(14 + safeDiff * 6, 39 + safeDiff * 15);
  const b = randInt(7 + safeDiff * 3, 19 + safeDiff * 7);
  const c = randInt(40, 120 + safeDiff * 40);
  const answer = a * b + c;
  return {
    type: 'math',
    prompt: 'Solve this arithmetic problem to prove intentional unlock:',
    display: `(${a} × ${b}) + ${c} = ?`,
    expectedAnswer: String(answer),
    hint: 'Multiply first, then add.',
  };
}

export function verifyChallengeAnswer(challenge, submittedAnswer, elapsedSeconds = 0) {
  if (!challenge) return { valid: false, reason: 'Challenge not found or expired.' };

  if (challenge.type === 'breathing') {
    const required = challenge.durationSeconds || 30;
    if (elapsedSeconds < Math.max(3, required - 2)) {
      return {
        valid: false,
        reason: `Please complete the breathing timer (${Math.ceil(required - elapsedSeconds)}s remaining).`,
      };
    }
    return { valid: true, reason: 'Mindful breathing reset completed.' };
  }

  const expected = String(challenge.expectedAnswer ?? '').trim();
  const actual = String(submittedAnswer ?? '').trim();

  if (!actual) {
    return { valid: false, reason: 'Please enter an answer before unlocking.' };
  }

  if (challenge.type === 'phrase') {
    if (actual === expected) return { valid: true, reason: 'Commitment pledge verified.' };
    return { valid: false, reason: 'Phrase must match exactly (including punctuation).' };
  }

  const normalizedActual = actual.replace(/\s|-/g, '');
  const normalizedExpected = expected.replace(/\s|-/g, '');
  if (normalizedActual === normalizedExpected) {
    return { valid: true, reason: 'Challenge verified. Temporary pass granted.' };
  }
  return { valid: false, reason: 'Incorrect answer. Stay mindful and try again.' };
}
