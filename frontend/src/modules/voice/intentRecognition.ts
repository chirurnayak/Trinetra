import { requestIntentParse, type ConversationTurnPayload } from '../../services/apiClient';
import type {
  CommandPriorityCategory,
  IntentResult,
  TrinetraIntent,
} from '../../types/voice';

const ALLOWED_INTENTS = new Set<TrinetraIntent>([
  'new_user',
  'existing_user',
  'confirm_yes',
  'confirm_no',
  'repeat',
  'help',
  'cancel',
  'go_back',
  'dashboard',
  'surroundings',
  'object_detection',
  'obstacle_detection',
  'read_text',
  'medicine_assistance',
  'prescription_reader',
  'medicine_reminders',
  'healthcare_assistance',
  'emergency',
  'navigation',
  'my_profile',
  'follow_up',
  'exit',
  'unknown',
]);

interface LocalRule {
  intent: TrinetraIntent;
  patterns: RegExp[];
  confidence: number;
  needsConfirmation: boolean;
}

const LOCAL_RULES: LocalRule[] = [
  {
    intent: 'emergency',
    patterns: [/\bemergency\b(?!\s+contact)/i, /\bsos\b/i, /\bhelp me\b/i, /\burgent\b/i, /\bdanger\b/i],
    confidence: 0.96,
    needsConfirmation: true,
  },
  {
    intent: 'confirm_yes',
    patterns: [/^(yes|yeah|yep|yup|correct|confirm|affirmative|sure|ok|okay|right)\b/i, /\bthat is correct\b/i, /\byes please\b/i],
    confidence: 0.95,
    needsConfirmation: false,
  },
  {
    intent: 'confirm_no',
    patterns: [/^(no|nope|nah|wrong|incorrect|negative|not right)\b/i, /\btry again\b/i],
    confidence: 0.95,
    needsConfirmation: false,
  },
  {
    intent: 'new_user',
    patterns: [/\bnew user\b/i, /\bregister\b/i, /\bsign up\b/i, /\bcreate account\b/i, /\bi am new\b/i, /^new$/i],
    confidence: 0.94,
    needsConfirmation: false,
  },
  {
    intent: 'existing_user',
    patterns: [/\bexisting user\b/i, /\blog\s?in\b/i, /\bsign in\b/i, /\balready registered\b/i, /\breturning\b/i, /^existing$/i],
    confidence: 0.94,
    needsConfirmation: false,
  },
  {
    intent: 'repeat',
    patterns: [/\brepeat\b/i, /\bread again\b/i, /\bsay that again\b/i, /\bpardon\b/i, /\bwhat did you say\b/i],
    confidence: 0.92,
    needsConfirmation: false,
  },
  {
    intent: 'help',
    patterns: [/\bhelp\b/i, /\bwhat can you do\b/i, /\bwhat can i say\b/i, /\boptions\b/i, /\bcommands\b/i, /\bmenu\b/i],
    confidence: 0.9,
    needsConfirmation: false,
  },
  {
    intent: 'go_back',
    patterns: [/\bgo back\b/i, /\bprevious (?:feature|module|screen|page)\b/i, /^back$/i],
    confidence: 0.93,
    needsConfirmation: false,
  },
  {
    intent: 'dashboard',
    patterns: [
      /\breturn to dashboard\b/i,
      /\bgo to dashboard\b/i,
      /\bopen dashboard\b/i,
      /\bmain dashboard\b/i,
      /\bhome screen\b/i,
    ],
    confidence: 0.93,
    needsConfirmation: false,
  },
  {
    intent: 'cancel',
    patterns: [
      /\bstop (?:reading|scanning|obstacle detection|object detection|navigation|listening)\b/i,
      /\bcancel\b/i,
      /\bstop\b/i,
      /\bnever mind\b/i,
    ],
    confidence: 0.9,
    needsConfirmation: false,
  },
  {
    intent: 'surroundings',
    patterns: [
      /\bsurroundings\b/i,
      /\bscene description\b/i,
      /\bdescribe scene\b/i,
      /\bwhat is happening around me\b/i,
      /\bdescribe my surroundings\b/i,
      /\bshow my surroundings\b/i,
      /\bsee my surroundings\b/i,
      /\bwhat is around me\b/i,
    ],
    confidence: 0.95,
    needsConfirmation: false,
  },
  {
    intent: 'object_detection',
    patterns: [
      /\bobject detection\b/i,
      /\bidentify objects?\b/i,
      /\bdetect objects?\b/i,
      /\bwhat is in front\b/i,
      /\bwhat do you see\b/i,
      /\bnear my feet\b/i,
      /\btake me to object detection\b/i,
    ],
    confidence: 0.92,
    needsConfirmation: false,
  },
  {
    intent: 'obstacle_detection',
    patterns: [/\bobstacles?\b/i, /\bpath clear\b/i, /\banything blocking\b/i, /\bwalk safely\b/i],
    confidence: 0.92,
    needsConfirmation: false,
  },
  {
    intent: 'read_text',
    patterns: [
      /\bread (?:the )?text\b/i,
      /\bread (?:the |that )?(?:board|signboard|document|notice|menu|book)\b/i,
      /\bread what(?:'s| is) in front\b/i,
      /\bread document\b/i,
      /\bread sign\b/i,
      /\bocr\b/i,
      /\bread this\b/i,
      /\bsignboard\b/i,
    ],
    confidence: 0.92,
    needsConfirmation: false,
  },
  {
    intent: 'prescription_reader',
    patterns: [/\bprescription\b/i, /\bread prescription\b/i],
    confidence: 0.93,
    needsConfirmation: false,
  },
  {
    intent: 'medicine_reminders',
    patterns: [/\breminder\b/i, /\bremind me\b/i, /\bmedicine schedule\b/i, /\bshow reminders\b/i, /\bdelete a reminder\b/i],
    confidence: 0.92,
    needsConfirmation: false,
  },
  {
    intent: 'medicine_assistance',
    patterns: [/\bmedicine\b/i, /\btablet\b/i, /\bpill\b/i, /\bpackaging\b/i],
    confidence: 0.89,
    needsConfirmation: false,
  },
  {
    intent: 'navigation',
    patterns: [
      /\bwhere am i\b/i,
      /\bnavigate\b/i,
      /\bnavigation\b/i,
      /\bdirections\b/i,
      /\btake me (?:to|there)\b/i,
      /\broute to\b/i,
      /\bgo (?:to|there)\b/i,
    ],
    confidence: 0.92,
    needsConfirmation: false,
  },
  {
    intent: 'healthcare_assistance',
    patterns: [/\bhealthcare\b/i, /\bhospital\b/i, /\bclinic\b/i, /\bpharmacy\b/i],
    confidence: 0.9,
    needsConfirmation: false,
  },
  {
    intent: 'my_profile',
    patterns: [/\bprofile\b/i, /\bmy account\b/i, /\bemergency contact\b/i, /\bsettings\b/i, /\bpreferences\b/i],
    confidence: 0.91,
    needsConfirmation: false,
  },
  {
    intent: 'follow_up',
    patterns: [
      /\btell me more about\b/i,
      /\b(?:first|second|third|1st|2nd|3rd)\s+(?:paragraph|line)\b/i,
      /\bsummarize\b/i,
    ],
    confidence: 0.91,
    needsConfirmation: false,
  },
  {
    intent: 'exit',
    patterns: [/\bexit\b/i, /\bquit\b/i, /\blog\s?out\b/i, /\bsign\s?out\b/i, /\bgoodbye\b/i],
    confidence: 0.9,
    needsConfirmation: true,
  },
];

function extractLocalEntities(
  intent: TrinetraIntent,
  normalizedText: string,
  memory?: Record<string, string>,
): Record<string, string> {
  const entities: Record<string, string> = {};

  if (intent === 'navigation') {
    if (/\bwhere am i\b/i.test(normalizedText)) {
      entities.nav_action = 'where_am_i';
    }
    const match = normalizedText.match(/(?:navigate to|take me to|directions to|route to|go to)\s+(.+)/i);
    if (match?.[1]) {
      const dest = match[1].replace(/[.?!]+$/g, '').trim();
      if (/^(there|that place)$/i.test(dest) && memory?.last_facility) {
        entities.destination = memory.last_facility;
      } else {
        entities.destination = dest;
      }
    } else if (/\b(?:take me|go|navigate)\s+(?:there|that place)\b/i.test(normalizedText) && memory?.last_facility) {
      entities.destination = memory.last_facility;
    } else if (memory?.destination) {
      entities.destination = memory.destination;
    }
  } else if (intent === 'medicine_reminders') {
    const timeMatch = normalizedText.match(/\bat\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i);
    if (timeMatch?.[1]) {
      entities.reminder_time = timeMatch[1].trim().toUpperCase();
    }
    const medMatch = normalizedText.match(/\btake\s+(?:my\s+)?([a-z0-9\s]+?)(?:\s+at\b|$)/i);
    if (medMatch?.[1]) {
      const medName = medMatch[1].trim();
      if (medName && !/^(medicine|my medicine)$/i.test(medName)) {
        entities.medicine_name = medName;
      }
    }
  } else if (intent === 'my_profile') {
    if (/\badd\b.*\bemergency contact\b|\bupdate\b.*\bemergency contact\b/i.test(normalizedText)) {
      entities.profile_action = 'add_emergency_contact';
    } else if (/\bread\b|\bshow\b|\bview\b/i.test(normalizedText)) {
      entities.profile_action = 'read_profile';
    }
  }

  return entities;
}

export function classifyCommandCategory(
  intent: TrinetraIntent,
): CommandPriorityCategory {
  if (intent === 'emergency') return 'EMERGENCY';
  if (intent === 'cancel' || intent === 'exit') return 'STOP_OR_CANCEL';
  if (
    intent === 'go_back' ||
    intent === 'dashboard' ||
    intent === 'surroundings' ||
    intent === 'object_detection' ||
    intent === 'obstacle_detection' ||
    intent === 'read_text' ||
    intent === 'medicine_assistance' ||
    intent === 'prescription_reader' ||
    intent === 'medicine_reminders' ||
    intent === 'healthcare_assistance' ||
    intent === 'navigation' ||
    intent === 'my_profile'
  ) {
    return 'GLOBAL_NAVIGATION';
  }
  if (intent === 'help' || intent === 'repeat') return 'GENERAL_QUESTION';
  if (
    intent === 'confirm_yes' ||
    intent === 'confirm_no' ||
    intent === 'new_user' ||
    intent === 'existing_user'
  ) {
    return 'MODULE_COMMAND';
  }
  return 'UNKNOWN';
}

export function isGlobalPriorityIntent(intent: TrinetraIntent): boolean {
  const cat = classifyCommandCategory(intent);
  return cat === 'GLOBAL_NAVIGATION' || cat === 'EMERGENCY' || cat === 'STOP_OR_CANCEL';
}

export function recognizeIntentLocally(
  transcript: string,
  expectedType?: string,
  memory?: Record<string, string>,
): IntentResult {
  const normalizedText = transcript.replace(/\s+/g, ' ').trim();

  if (expectedType === 'yes_no') {
    for (const intentName of ['confirm_yes', 'confirm_no', 'repeat', 'cancel'] as TrinetraIntent[]) {
      const rule = LOCAL_RULES.find((r) => r.intent === intentName);
      if (rule && rule.patterns.some((p) => p.test(normalizedText))) {
        return {
          intent: rule.intent,
          category: classifyCommandCategory(rule.intent),
          confidence: rule.confidence,
          entities: {},
          source: 'local_fallback',
          needsConfirmation: rule.needsConfirmation,
          normalizedText,
        };
      }
    }
  }

  for (const rule of LOCAL_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(normalizedText))) {
      return {
        intent: rule.intent,
        category: classifyCommandCategory(rule.intent),
        confidence: rule.confidence,
        entities: extractLocalEntities(rule.intent, normalizedText, memory),
        source: 'local_fallback',
        needsConfirmation: rule.needsConfirmation,
        normalizedText,
      };
    }
  }

  return {
    intent: 'unknown',
    category: 'UNKNOWN',
    confidence: 0.25,
    entities: {},
    source: 'local_fallback',
    needsConfirmation: false,
    normalizedText,
  };
}

export async function recognizeIntent(params: {
  transcript: string;
  context?: string;
  expectedType?: string;
  history?: ConversationTurnPayload[];
  memory?: Record<string, string>;
  useBackend?: boolean;
}): Promise<IntentResult> {
  const local = recognizeIntentLocally(params.transcript, params.expectedType, params.memory);

  const trivialFastIntents = new Set<TrinetraIntent>([
    'new_user',
    'existing_user',
    'confirm_yes',
    'confirm_no',
    'repeat',
    'help',
    'cancel',
    'go_back',
    'dashboard',
  ]);
  if (
    params.useBackend === false ||
    (trivialFastIntents.has(local.intent) && local.confidence >= 0.9)
  ) {
    return local;
  }

  try {
    const remote = await requestIntentParse({
      transcript: params.transcript,
      context: params.context,
      expectedType: params.expectedType,
      history: params.history,
      memory: params.memory,
    });
    const intent = ALLOWED_INTENTS.has(remote.intent as TrinetraIntent)
      ? (remote.intent as TrinetraIntent)
      : 'unknown';
    return {
      intent,
      targetModule: remote.target_module,
      requiresCamera: remote.requires_camera,
      confirmationPrompt: remote.confirmation_prompt,
      clarificationQuestion: remote.clarification_question,
      category: classifyCommandCategory(intent),
      confidence: remote.confidence,
      entities: remote.entities ?? {},
      source: remote.source,
      needsConfirmation: remote.needs_confirmation,
      normalizedText: remote.normalized_text || local.normalizedText,
    };
  } catch {
    return local;
  }
}
