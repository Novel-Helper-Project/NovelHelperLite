import type { Role } from '@anh/compat-core';
import { buildRoleMarkdownContent } from '@anh/compat-core';
import { MarkdownString } from 'src/services/codeRuntimePrimitives';
import { Uri } from 'monaco-editor';

/** Only host data is adapted here; content rules belong to Code. */
export function buildAnhRoleMarkdown(role: Role, defaultColor?: string): MarkdownString {
  const markdown = new MarkdownString(
    buildRoleMarkdownContent(role, {
      ...(defaultColor === undefined ? {} : { defaultColor }),
      boundTags: Array.isArray(role.lookupKeys_boundTags)
        ? role.lookupKeys_boundTags.filter((tag): tag is string => typeof tag === 'string')
        : [],
    }),
    true,
  );
  if (role.sourcePath) markdown.baseUri = Uri.file(role.sourcePath);
  return markdown;
}
