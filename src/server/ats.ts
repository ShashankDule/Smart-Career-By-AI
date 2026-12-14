import type { AtsAnalysis, Resume, User } from './types.js';

export function analyzeResume(r: Resume, owner: User): AtsAnalysis {
  const categories: Record<string, number> = {};

  categories['Contact information'] =
    r.full_name && (owner.email || r.phone) ? 10 : r.full_name ? 4 : 0;

  const filledCoreSections = [r.education, r.skills, r.projects, r.experience].filter(
    (x) => Boolean(x && x.trim()),
  ).length;
  categories['Structure'] = filledCoreSections >= 3 ? 15 : 8;

  categories['Education'] =
    r.education && r.education.trim().length > 12 ? 10 : r.education ? 2 : 0;

  const skills = (r.skills || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  categories['Skills'] = Math.min(20, skills.length * 3);

  categories['Projects / experience'] =
    (r.projects ? 10 : 0) + (r.experience ? 10 : 0);

  categories['Target role keywords'] = r.target_role ? 15 : 0;

  const totalLen = [r.summary || '', r.education || '', r.projects || '', r.experience || '']
    .join(' ')
    .length;
  categories['Formatting'] = totalLen < 6000 ? 10 : 5;

  const rawSum = Object.values(categories).reduce((acc, n) => acc + n, 0);
  const score = Math.min(100, rawSum);

  const tips: string[] = [];
  if (!r.phone) {
    tips.push('Add a phone number so recruiters can contact you.');
  }
  if (!r.target_role) {
    tips.push('Add a target role to focus your resume.');
  }
  if (skills.length < 5) {
    tips.push('Add relevant skills you can demonstrate; list five or more when accurate.');
  }
  if (!r.projects) {
    tips.push('Add a project with your contribution, tools and outcome.');
  }
  if (r.summary && r.summary.trim().split(/\s+/).filter(Boolean).length < 12) {
    tips.push('Expand the summary with your focus, strongest relevant skills and target role.');
  }
  if (!r.education) {
    tips.push('Add qualification, institution and graduation year.');
  }

  return {
    score,
    categories,
    suggestions: tips,
    note: 'Heuristic estimate only; employer systems differ.',
  };
}
