import { generateCharacterGalleryJson5, generateCharacterGalleryCsv, generateMarkdownRoleTemplate,
  generateSensitiveWordsJson5, generateVocabularyJson5, generateRegexPatternsTemplate } from '@anh/compat-core';

// The Code wizard and Lite wizard use the same generators.
export const CHARACTER_GALLERY_JSON5 = generateCharacterGalleryJson5();
export const CHARACTER_GALLERY_CSV = generateCharacterGalleryCsv();
export const CHARACTER_GALLERY_MARKDOWN = generateMarkdownRoleTemplate();
export const SENSITIVE_WORDS_JSON5 = generateSensitiveWordsJson5();
export const VOCABULARY_JSON5 = generateVocabularyJson5();
export const REGEX_PATTERNS_JSON5 = generateRegexPatternsTemplate();
