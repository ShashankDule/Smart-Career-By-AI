import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import session from 'express-session';
import multer from 'multer';
import nunjucks from 'nunjucks';
import PDFDocument from 'pdfkit';
import { Document, HeadingLevel, Packer, Paragraph } from 'docx';

import { analyzeResume } from './src/server/ats.js';
import {
  applications,
  CITY_COORDS,
  createApplication,
  createEmptyResume,
  createUser,
  deleteUserAndRecords,
  findUserByEmail,
  hasAdminUser,
  haversineKm,
  isAdminEnvConfigured,
  jobs,
  resolveCityCoords,
  resumesByUserId,
  seedDemoStudents,
  seedInitialData,
  updateUserPassword,
  users,
  verifyPassword,
} from './src/server/store.js';
import type { Resume, User } from './src/server/types.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

declare module 'express-session' {
  interface SessionData {
    userId?: number;
    csrfToken?: string;
    flashes?: Array<[string, string]>;
  }
}

interface AuthedRequest extends Request {
  currentUser?: User | null;
}

const TEMPLATES = [
  'Modern Professional',
  'ATS Classic',
  'Fresher Resume',
  'Technical Developer',
  'Data Analyst',
  'Business and Management',
  'Academic Resume',
  'Creative Resume',
];

const STAGES = [
  'Interested',
  'Resume Prepared',
  'Applied',
  'Application Viewed',
  'Shortlisted',
  'Assessment',
  'Interview Scheduled',
  'Interview Completed',
  'Offer Received',
  'Rejected',
  'Withdrawn',
];

const QUESTIONS: Record<string, string[]> = {
  HR: [
    'Tell me about yourself.',
    'Describe a project you learned from.',
    'Why are you interested in this role?',
  ],
  Python: [
    'How do lists and tuples differ?',
    'What is a Python dictionary?',
    'How does exception handling work?',
  ],
  SQL: [
    'Explain INNER JOIN versus LEFT JOIN.',
    'How would you find duplicate rows?',
    'What is an index used for?',
  ],
  'Web Development': [
    'What does an HTTP status code represent?',
    'Explain semantic HTML.',
    'How do CSS flex and grid differ?',
  ],
};

const SKILL_TARGETS: Record<string, string[]> = {
  'data analyst': ['sql', 'excel', 'statistics', 'data visualization', 'power bi'],
  python: ['python', 'sql', 'git', 'testing', 'rest api'],
  'web developer': ['html', 'css', 'javascript', 'accessibility', 'git'],
};

const SECRET_KEY =
  process.env.SESSION_SECRET ||
  process.env.SECRET_KEY ||
  crypto.randomBytes(32).toString('hex');

function urlFor(endpoint: string, params?: Record<string, unknown>): string {
  const cleanParams: Record<string, unknown> = {};
  if (params && typeof params === 'object') {
    for (const [k, v] of Object.entries(params)) {
      if (k !== '__keywords' && v !== undefined && v !== null) {
        cleanParams[k] = v;
      }
    }
  }

  const routeMap: Record<string, string> = {
    'static': `/static/${String(cleanParams.filename || '')}`,
    'main.index': '/',
    'main.dashboard': '/dashboard',
    'auth.register': '/register',
    'auth.login': '/login',
    'auth.logout': '/logout',
    'resume.edit': '/resume/edit',
    'resume.preview': '/resume/preview',
    'resume.analysis': '/resume/analysis',
    'resume.download_pdf': '/resume/download.pdf',
    'resume.download_docx': '/resume/download.docx',
    'jobs.index': '/jobs/',
    'jobs.apply': `/jobs/${String(cleanParams.job_id || '')}/apply`,
    'jobs.applications': '/jobs/applications',
    'jobs.update_application': `/jobs/applications/${String(cleanParams.app_id || '')}`,
    'jobs.delete_application': `/jobs/applications/${String(cleanParams.app_id || '')}/delete`,
    'jobs.export_csv': '/jobs/applications.csv',
    'career.interview': '/career/interview',
    'career.skills': '/career/skills',
    'account.settings': '/account/',
    'account.export': '/account/export.json',
    'account.delete': '/account/delete',
    'account.forgot': '/account/forgot-password',
    'account.reset': `/account/reset/${String(cleanParams.token || '')}`,
    'admin.setup': '/admin/setup',
    'admin.students': '/admin/students',
    'admin.resumes': '/admin/resumes',
    'admin.student_resume': `/admin/students/${String(cleanParams.user_id || '')}`,
    'admin.student_pdf': `/admin/students/${String(cleanParams.user_id || '')}/download.pdf`,
    'admin.student_docx': `/admin/students/${String(cleanParams.user_id || '')}/download.docx`,
    'admin.export_demo_csv': '/admin/students/export-demo.csv',
    'admin.export_all_csv': '/admin/students/export-all.csv',
    'admin.import_demo_csv': '/admin/students/import-demo.csv',
    'admin.seed_demo': '/admin/students/seed-demo',
  };

  let base = routeMap[endpoint] || '/';
  if (endpoint === 'admin.students' || endpoint === 'admin.resumes') {
    const query = new URLSearchParams();
    if (cleanParams.q) query.set('q', String(cleanParams.q));
    if (cleanParams.page) query.set('page', String(cleanParams.page));
    if (cleanParams.status) query.set('status', String(cleanParams.status));
    if (cleanParams.stage) query.set('stage', String(cleanParams.stage));
    const qs = query.toString();
    if (qs) base += `?${qs}`;
  }
  return base;
}

function flash(req: Request, message: string, category = 'info'): void {
  if (!req.session.flashes) {
    req.session.flashes = [];
  }
  req.session.flashes.push([category, message]);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidUrl(val: string): boolean {
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatDateDdMonYyyy(date: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const d = String(date.getDate()).padStart(2, '0');
  const m = months[date.getMonth()];
  const y = date.getFullYear();
  return `${d} ${m} ${y}`;
}

function csvEscape(val: string): string {
  const safe = /^[=+\-@]/.test(val) ? `'${val}` : val;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const cleanText = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"' && cleanText[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (cleanText[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function signResetToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ email, exp: Date.now() + 30 * 60 * 1000 }),
    'utf-8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET_KEY).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyResetToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SECRET_KEY).update(payload).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      email?: string;
      exp?: number;
    };
    if (!data.email || !data.exp || Date.now() > data.exp) {
      return null;
    }
    return data.email;
  } catch {
    return null;
  }
}

export function createApp() {
  seedInitialData();

  const app = express();
  app.set('trust proxy', 1);

  const viewsDir = fs.existsSync(path.join(__dirname, 'views'))
    ? path.join(__dirname, 'views')
    : path.resolve(process.cwd(), 'views');
  const publicDir = fs.existsSync(path.join(__dirname, 'public'))
    ? path.join(__dirname, 'public')
    : path.resolve(process.cwd(), 'public');
  const nunjucksEnv = nunjucks.configure(viewsDir, {
    autoescape: true,
    express: app,
    noCache: process.env.NODE_ENV !== 'production',
  });
  nunjucksEnv.addGlobal('url_for', urlFor);
  nunjucksEnv.addFilter('tojson', (val: unknown) => {
    const safeJson = JSON.stringify(val ?? null).replace(/</g, '\\u003c');
    return new nunjucks.runtime.SafeString(safeJson);
  });

  app.use(express.static(publicDir));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));
  app.use(express.json({ limit: '5mb' }));

  const sessionMiddleware = session({
    secret: SECRET_KEY,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    sessionMiddleware(req, res, () => {
      const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
      if (isHttps && req.session?.cookie) {
        req.session.cookie.sameSite = 'none';
        req.session.cookie.secure = true;
      }
      next();
    });
  });

  // Attach user, CSRF token, and flash helper per request
  app.use((req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.session.csrfToken) {
      req.session.csrfToken = crypto.randomBytes(24).toString('hex');
    }
    const user = req.session.userId ? users.get(req.session.userId) ?? null : null;
    if (req.session.userId && !user) {
      req.session.userId = undefined;
    }
    req.currentUser = user;

    res.locals.current_user = user
      ? {
          ...user,
          is_authenticated: true,
        }
      : { is_authenticated: false };
    res.locals.admin_configured = isAdminEnvConfigured() || hasAdminUser();
    res.locals.csrf_token = () => req.session.csrfToken || '';
    res.locals.get_flashed_messages = (withCategories = false) => {
      const items = req.session.flashes || [];
      req.session.flashes = [];
      if (withCategories) return items;
      return items.map(([, msg]) => msg);
    };
    next();
  });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
  });

  function verifyCsrf(req: Request, res: Response, next: NextFunction): void {
    const token = req.body?.csrf_token;
    if (!token || token !== req.session.csrfToken) {
      res.status(400).send('Invalid or missing CSRF token.');
      return;
    }
    next();
  }

  function requireLogin(req: AuthedRequest, res: Response, next: NextFunction): void {
    if (!req.currentUser) {
      const nextUrl = encodeURIComponent(req.originalUrl);
      res.redirect(`/login?next=${nextUrl}`);
      return;
    }
    next();
  }

  function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
    if (!req.currentUser) {
      const nextUrl = encodeURIComponent(req.originalUrl);
      res.redirect(`/login?next=${nextUrl}`);
      return;
    }
    if (req.currentUser.role !== 'admin') {
      res.status(403).send('Forbidden');
      return;
    }
    next();
  }

  function getOrCreateUserResume(user: User): Resume {
    return resumesByUserId.get(user.id) || createEmptyResume(user.id);
  }

  // ---- Main routes ----
  app.get('/', (_req: AuthedRequest, res: Response) => {
    res.render('home.html');
  });

  function computeCompletion(r: Resume | null): number {
    if (!r) return 0;
    const fields = [r.full_name, r.phone, r.target_role, r.summary, r.education, r.skills, r.projects];
    return Math.round(
      (fields.filter((x) => Boolean(x && x.trim())).length / fields.length) * 100,
    );
  }

  function buildStudentSummaries() {
    return Array.from(users.values())
      .filter((u) => u.role === 'student')
      .map((u) => {
        const resume = resumesByUserId.get(u.id) || null;
        const completion = computeCompletion(resume);
        const atsScore = resume ? analyzeResume(resume, u).score : 0;
        const userApps = applications
          .filter((a) => a.userId === u.id)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const latestStage = userApps[0]?.status || 'No applications';
        const statusKey =
          completion >= 70
            ? 'ready'
            : resume && (resume.skills.trim() || resume.education.trim() || resume.full_name.trim())
              ? 'in_progress'
              : 'not_started';
        return {
          ...u,
          created_at_formatted: formatDateDdMonYyyy(u.createdAt),
          resume,
          completion,
          ats_score: atsScore,
          apps_count: userApps.length,
          latest_stage: latestStage,
          status_key: statusKey,
          skills_preview: (resume?.skills || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 4),
          is_demo: u.email.startsWith('demo.') && u.email.endsWith('@example.test'),
        };
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  app.get('/dashboard', requireLogin, (req: AuthedRequest, res: Response) => {
    const user = req.currentUser!;
    if (user.role === 'admin') {
      const summaries = buildStudentSummaries();
      const totalStudents = summaries.length;
      const totalApps = applications.length;

      const stageCounts: Record<string, number> = {};
      for (const a of applications) {
        stageCounts[a.status] = (stageCounts[a.status] || 0) + 1;
      }
      const statusesList = Object.entries(stageCounts)
        .map(([stage, count]) => ({
          stage,
          count,
          pct: totalApps ? Math.round((count / totalApps) * 100) : 0,
        }))
        .sort((a, b) => b.count - a.count);

      const readyCount = summaries.filter((s) => s.status_key === 'ready').length;
      const inProgressCount = summaries.filter((s) => s.status_key === 'in_progress').length;
      const notStartedCount = summaries.filter((s) => s.status_key === 'not_started').length;
      const activeApplicants = summaries.filter((s) => s.apps_count > 0).length;
      const avgAts = totalStudents
        ? Math.round(summaries.reduce((acc, s) => acc + s.ats_score, 0) / totalStudents)
        : 0;
      const avgCompletion = totalStudents
        ? Math.round(summaries.reduce((acc, s) => acc + s.completion, 0) / totalStudents)
        : 0;

      const b0 = summaries.filter((s) => s.ats_score < 40).length;
      const b1 = summaries.filter((s) => s.ats_score >= 40 && s.ats_score < 60).length;
      const b2 = summaries.filter((s) => s.ats_score >= 60 && s.ats_score < 80).length;
      const b3 = summaries.filter((s) => s.ats_score >= 80).length;
      const maxBucket = Math.max(1, b0, b1, b2, b3);
      const atsBuckets = [
        { label: '0–39', count: b0, pct: Math.round((b0 / maxBucket) * 100), color: '#c45c5c' },
        { label: '40–59', count: b1, pct: Math.round((b1 / maxBucket) * 100), color: '#d38a2d' },
        { label: '60–79', count: b2, pct: Math.round((b2 / maxBucket) * 100), color: '#246b8f' },
        { label: '80–100', count: b3, pct: Math.round((b3 / maxBucket) * 100), color: '#2d7d78' },
      ];

      const skillFreq = new Map<string, number>();
      const cityFreq = new Map<string, number>();
      const roleFreq = new Map<string, number>();
      for (const s of summaries) {
        if (s.resume?.skills) {
          for (const sk of s.resume.skills.split(',')) {
            const clean = sk.trim();
            if (clean) skillFreq.set(clean, (skillFreq.get(clean) || 0) + 1);
          }
        }
        const city = (s.resume?.city || '').trim() || 'Unspecified';
        cityFreq.set(city, (cityFreq.get(city) || 0) + 1);
        const role = (s.resume?.target_role || '').trim() || 'Unspecified';
        roleFreq.set(role, (roleFreq.get(role) || 0) + 1);
      }

      const topSkills = Array.from(skillFreq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([label, count]) => ({
          label,
          count,
          pct: totalStudents ? Math.round((count / totalStudents) * 100) : 0,
        }));

      const cityBreakdown = Array.from(cityFreq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, count]) => ({
          label,
          count,
          pct: totalStudents ? Math.round((count / totalStudents) * 100) : 0,
        }));

      const roleBreakdown = Array.from(roleFreq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, count]) => ({
          label,
          count,
          pct: totalStudents ? Math.round((count / totalStudents) * 100) : 0,
        }));

      res.render('admin_dashboard.html', {
        users_count: totalStudents,
        apps_count: totalApps,
        statuses_list: statusesList,
        statuses_count: statusesList.length,
        ready_count: readyCount,
        in_progress_count: inProgressCount,
        not_started_count: notStartedCount,
        active_applicants: activeApplicants,
        avg_ats: avgAts,
        avg_completion: avgCompletion,
        ats_buckets: atsBuckets,
        top_skills: topSkills,
        city_breakdown: cityBreakdown,
        role_breakdown: roleBreakdown,
        jobs_count: jobs.length,
        recent_students: summaries.slice(0, 6),
        readiness_total: Math.max(1, totalStudents),
      });
      return;
    }
    if (user.role === 'placement') {
      const studentCount = Array.from(users.values()).filter((u) => u.role === 'student').length;
      res.render('placement.html', {
        users_count: studentCount,
        apps_count: applications.length,
      });
      return;
    }

    const r = getOrCreateUserResume(user);
    const fields = [r.full_name, r.phone, r.target_role, r.summary, r.education, r.skills, r.projects];
    const completion = Math.round(
      (fields.filter((x) => Boolean(x && x.trim())).length / fields.length) * 100,
    );
    const userApps = applications.filter((a) => a.userId === user.id);
    const atsScore = analyzeResume(r, user).score;
    const nearbyPreview = buildJobMatches(r, userApps, {
      city: r.city || '',
      radius: 'all',
      sort: 'best',
    }).slice(0, 3);
    res.render('dashboard.html', {
      resume: r,
      completion,
      apps: userApps,
      jobs_count: jobs.length,
      ats_score: atsScore,
      nearby_jobs: nearbyPreview,
    });
  });

  // ---- Auth routes ----
  function renderRegisterForm(
    res: Response,
    values: { email?: string } = {},
    errors: Record<string, string[]> = {},
  ) {
    res.render('auth.html', {
      title: 'Create account',
      submit_label: 'Create account',
      show_remember: false,
      form_fields: [
        {
          name: 'email',
          label: 'Email',
          type: 'email',
          value: values.email || '',
          required: true,
          errors: errors.email || [],
        },
        {
          name: 'password',
          label: 'Password',
          type: 'password',
          value: '',
          required: true,
          errors: errors.password || [],
        },
        {
          name: 'confirm',
          label: 'Confirm password',
          type: 'password',
          value: '',
          required: true,
          errors: errors.confirm || [],
        },
      ],
    });
  }

  app.get('/register', (req: AuthedRequest, res: Response) => {
    if (req.currentUser) {
      res.redirect('/dashboard');
      return;
    }
    renderRegisterForm(res);
  });

  app.post('/register', verifyCsrf, (req: AuthedRequest, res: Response) => {
    if (req.currentUser) {
      res.redirect('/dashboard');
      return;
    }
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const confirm = String(req.body.confirm || '');
    const errors: Record<string, string[]> = {};

    if (!email || !isValidEmail(email) || email.length > 254) {
      errors.email = ['Invalid email address.'];
    }
    if (password.length < 10) {
      errors.password = ['Use at least 10 characters.'];
    }
    if (confirm !== password) {
      errors.confirm = ['Field must be equal to password.'];
    }

    if (Object.keys(errors).length > 0) {
      renderRegisterForm(res, { email }, errors);
      return;
    }

    if (findUserByEmail(email)) {
      flash(req, 'An account with this email already exists.', 'warning');
      renderRegisterForm(res, { email });
      return;
    }

    const user = createUser(email, password, 'student');
    req.session.userId = user.id;
    res.redirect('/resume/edit');
  });

  function renderLoginForm(
    res: Response,
    values: { email?: string; remember?: boolean } = {},
    errors: Record<string, string[]> = {},
  ) {
    res.render('auth.html', {
      title: 'Sign in',
      submit_label: 'Sign in',
      show_remember: true,
      remember_checked: Boolean(values.remember),
      form_fields: [
        {
          name: 'email',
          label: 'Email',
          type: 'email',
          value: values.email || '',
          required: true,
          errors: errors.email || [],
        },
        {
          name: 'password',
          label: 'Password',
          type: 'password',
          value: '',
          required: true,
          errors: errors.password || [],
        },
      ],
    });
  }

  app.get('/login', (req: AuthedRequest, res: Response) => {
    if (req.currentUser) {
      res.redirect('/dashboard');
      return;
    }
    renderLoginForm(res);
  });

  app.post('/login', verifyCsrf, (req: AuthedRequest, res: Response) => {
    if (req.currentUser) {
      res.redirect('/dashboard');
      return;
    }
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const remember = Boolean(req.body.remember);
    const errors: Record<string, string[]> = {};

    if (!email || !isValidEmail(email)) {
      errors.email = ['Invalid email address.'];
    }
    if (!password) {
      errors.password = ['This field is required.'];
    }
    if (Object.keys(errors).length > 0) {
      renderLoginForm(res, { email, remember }, errors);
      return;
    }

    const user = findUserByEmail(email);
    if (user && verifyPassword(user, password)) {
      req.session.userId = user.id;
      if (remember && req.session.cookie) {
        req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000;
      }
      const nextTarget = String(req.query.next || '');
      if (nextTarget.startsWith('/') && !nextTarget.startsWith('//')) {
        res.redirect(nextTarget);
        return;
      }
      res.redirect('/dashboard');
      return;
    }

    flash(req, 'Email or password was not recognized.', 'danger');
    renderLoginForm(res, { email, remember });
  });

  app.post('/logout', requireLogin, verifyCsrf, (req: AuthedRequest, res: Response) => {
    req.session.userId = undefined;
    res.redirect('/');
  });

  // ---- Resume routes ----
  function buildResumeFormFields(r: Resume, errors: Record<string, string[]> = {}) {
    const defs: Array<{
      name: keyof Resume;
      label: string;
      kind: 'text' | 'textarea' | 'select';
      choices?: string[];
    }> = [
      { name: 'full_name', label: 'Full name', kind: 'text' },
      { name: 'phone', label: 'Mobile number', kind: 'text' },
      { name: 'city', label: 'City', kind: 'text' },
      { name: 'target_role', label: 'Target job role', kind: 'text' },
      { name: 'linkedin', label: 'LinkedIn URL', kind: 'text' },
      { name: 'github', label: 'GitHub URL', kind: 'text' },
      { name: 'portfolio', label: 'Portfolio URL', kind: 'text' },
      { name: 'summary', label: 'Summary / objective', kind: 'textarea' },
      { name: 'education', label: 'Education', kind: 'textarea' },
      { name: 'skills', label: 'Skills (comma separated)', kind: 'textarea' },
      { name: 'projects', label: 'Projects', kind: 'textarea' },
      { name: 'experience', label: 'Experience / internships', kind: 'textarea' },
      { name: 'certifications', label: 'Certifications and achievements', kind: 'textarea' },
      { name: 'template', label: 'Template', kind: 'select', choices: TEMPLATES },
    ];
    return defs.map((d) => ({
      ...d,
      value: String(r[d.name] || ''),
      errors: errors[d.name] || [],
    }));
  }

  app.get('/resume/edit', requireLogin, (req: AuthedRequest, res: Response) => {
    const r = getOrCreateUserResume(req.currentUser!);
    res.render('resume_form.html', { form_fields: buildResumeFormFields(r) });
  });

  app.post('/resume/edit', requireLogin, verifyCsrf, (req: AuthedRequest, res: Response) => {
    const r = getOrCreateUserResume(req.currentUser!);
    const limits: Record<string, number> = {
      full_name: 120,
      phone: 40,
      city: 100,
      target_role: 120,
      linkedin: 300,
      github: 300,
      portfolio: 300,
      summary: 2000,
      education: 3000,
      skills: 2000,
      projects: 4000,
      experience: 4000,
      certifications: 2000,
    };

    const errors: Record<string, string[]> = {};
    const draft = { ...r };

    for (const [field, maxLen] of Object.entries(limits)) {
      const val = String(req.body[field] || '');
      (draft as Record<string, unknown>)[field] = val;
      if (val.length > maxLen) {
        errors[field] = [`Field cannot be longer than ${maxLen} characters.`];
      }
      if ((field === 'linkedin' || field === 'github' || field === 'portfolio') && val.trim() && !isValidUrl(val.trim())) {
        errors[field] = ['Invalid URL.'];
      }
    }

    const template = String(req.body.template || 'ATS Classic');
    draft.template = TEMPLATES.includes(template) ? template : 'ATS Classic';

    if (Object.keys(errors).length > 0) {
      res.render('resume_form.html', { form_fields: buildResumeFormFields(draft, errors) });
      return;
    }

    Object.assign(r, draft, { updatedAt: new Date() });
    flash(req, 'Resume saved.', 'success');
    res.redirect('/resume/preview');
  });

  app.get('/resume/preview', requireLogin, (req: AuthedRequest, res: Response) => {
    const user = req.currentUser!;
    const r = getOrCreateUserResume(user);
    res.render('preview.html', { r, analysis: analyzeResume(r, user) });
  });

  app.get('/resume/analysis', requireLogin, (req: AuthedRequest, res: Response) => {
    const user = req.currentUser!;
    const r = getOrCreateUserResume(user);
    res.render('analysis.html', { a: analyzeResume(r, user) });
  });

  function generatePdfBuffer(r: Resume, owner: User): Promise<Buffer> {
    return new Promise((resolve) => {
      const doc = new PDFDocument({ size: 'LETTER', margin: 54, info: { Title: 'Resume' } });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));

      doc.fontSize(20).font('Helvetica-Bold').text(r.full_name || 'Resume');
      if (r.target_role) {
        doc.moveDown(0.3).fontSize(13).font('Helvetica-Bold').text(r.target_role);
      }
      const contactLine = [owner.email, r.phone, r.city].filter(Boolean).join(' · ');
      if (contactLine) {
        doc.moveDown(0.3).fontSize(10).font('Helvetica').text(contactLine);
      }

      const sections: Array<[string, string]> = [
        ['Professional Summary', r.summary],
        ['Education', r.education],
        ['Skills', r.skills],
        ['Projects', r.projects],
        ['Experience', r.experience],
        ['Certifications & Achievements', r.certifications],
      ];

      for (const [heading, value] of sections) {
        if (value && value.trim()) {
          doc.moveDown(0.8).fontSize(13).font('Helvetica-Bold').text(heading);
          doc.moveDown(0.2).fontSize(10).font('Helvetica').text(value);
        }
      }
      doc.end();
    });
  }

  async function generateDocxBuffer(r: Resume, owner: User): Promise<Buffer> {
    const children: Paragraph[] = [
      new Paragraph({ text: r.full_name || 'Resume', heading: HeadingLevel.TITLE }),
    ];
    if (r.target_role) {
      children.push(new Paragraph({ text: r.target_role, heading: HeadingLevel.HEADING_2 }));
    }
    const contact = [owner.email, r.phone, r.city, r.linkedin, r.github, r.portfolio]
      .filter(Boolean)
      .join(' · ');
    if (contact) {
      children.push(new Paragraph({ text: contact }));
    }

    const sections: Array<[string, string]> = [
      ['Professional Summary', r.summary],
      ['Education', r.education],
      ['Skills', r.skills],
      ['Projects', r.projects],
      ['Experience', r.experience],
      ['Certifications & Achievements', r.certifications],
    ];

    for (const [heading, value] of sections) {
      if (value && value.trim()) {
        children.push(new Paragraph({ text: heading, heading: HeadingLevel.HEADING_1 }));
        for (const line of value.split(/\r?\n/)) {
          children.push(new Paragraph({ text: line }));
        }
      }
    }

    const doc = new Document({ sections: [{ children }] });
    return Packer.toBuffer(doc);
  }

  app.get('/resume/download.pdf', requireLogin, async (req: AuthedRequest, res: Response) => {
    const user = req.currentUser!;
    const r = getOrCreateUserResume(user);
    const buffer = await generatePdfBuffer(r, user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=resume.pdf');
    res.send(buffer);
  });

  app.get('/resume/download.docx', requireLogin, async (req: AuthedRequest, res: Response) => {
    const user = req.currentUser!;
    const r = getOrCreateUserResume(user);
    const buffer = await generateDocxBuffer(r, user);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader('Content-Disposition', 'attachment; filename=resume.docx');
    res.send(buffer);
  });

  function buildJobMatches(
    r: Resume,
    userApps: typeof applications,
    opts: {
      q?: string;
      city?: string;
      lat?: number | null;
      lng?: number | null;
      radius?: string;
      jobType?: string;
      sort?: string;
    },
  ) {
    const qLower = (opts.q || '').trim().toLowerCase();
    const cityText = (opts.city || '').trim();
    const cityLower = cityText.toLowerCase();
    const jobType = (opts.jobType || 'All').trim();
    const radius = (opts.radius || 'all').trim();
    const sort = (opts.sort || 'best').trim();

    let origin: { label: string; lat: number; lng: number } | null = null;
    if (typeof opts.lat === 'number' && Number.isFinite(opts.lat) && typeof opts.lng === 'number' && Number.isFinite(opts.lng)) {
      origin = { label: cityText || 'Your GPS location', lat: opts.lat, lng: opts.lng };
    } else if (cityText && cityLower !== 'all' && cityLower !== 'remote') {
      origin = resolveCityCoords(cityText);
    }

    const userSkills = new Set(
      (r.skills || '')
        .split(',')
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    );
    const trackedIds = new Set(userApps.map((a) => a.jobId).filter((id): id is number => id !== null));

    let list = jobs
      .filter((job) => {
        if (qLower) {
          const hit =
            job.title.toLowerCase().includes(qLower) ||
            job.company.toLowerCase().includes(qLower) ||
            job.location.toLowerCase().includes(qLower) ||
            job.required_skills.toLowerCase().includes(qLower);
          if (!hit) return false;
        }
        if (jobType !== 'All' && (job.job_type || 'Fresher') !== jobType) {
          return false;
        }
        return true;
      })
      .map((job) => {
        const reqSkills = job.required_skills
          .split(',')
          .map((x) => x.trim().toLowerCase())
          .filter(Boolean);
        const matches = reqSkills.filter((s) => userSkills.has(s)).sort();
        const missing = reqSkills.filter((s) => !userSkills.has(s)).sort();
        const score = Math.round((100 * matches.length) / Math.max(1, reqSkills.length));
        const isRemote = job.city_key === 'remote' || job.location.toLowerCase() === 'remote';

        let distanceKm: number | null = null;
        if (!isRemote && origin && typeof job.lat === 'number' && typeof job.lng === 'number') {
          distanceKm = haversineKm(origin.lat, origin.lng, job.lat, job.lng);
        }

        const sameCity =
          Boolean(cityLower) &&
          cityLower !== 'all' &&
          (job.location.toLowerCase().includes(cityLower) || job.city_key === cityLower);

        return {
          job,
          score,
          matches,
          missing,
          distanceKm,
          isRemote,
          sameCity,
          tracked: job.id !== null && trackedIds.has(job.id),
        };
      });

    if (radius === 'remote') {
      list = list.filter((item) => item.isRemote);
    } else if (radius === '25' || radius === '100' || radius === '250') {
      const maxKm = Number(radius);
      list = list.filter(
        (item) =>
          item.isRemote ||
          item.sameCity ||
          (item.distanceKm !== null && item.distanceKm <= maxKm),
      );
    }

    list.sort((a, b) => {
      if (sort === 'match') {
        return b.score - a.score;
      }
      if (sort === 'nearest') {
        const da = a.isRemote ? 9999 : (a.distanceKm ?? 5000);
        const db = b.isRemote ? 9999 : (b.distanceKm ?? 5000);
        return da - db || b.score - a.score;
      }
      // 'best': combine nearby preference + skill match
      const bonusA = (a.sameCity ? 30 : a.distanceKm !== null && a.distanceKm <= 100 ? 20 : a.isRemote ? 10 : 0);
      const bonusB = (b.sameCity ? 30 : b.distanceKm !== null && b.distanceKm <= 100 ? 20 : b.isRemote ? 10 : 0);
      return b.score + bonusB - (a.score + bonusA);
    });

    return list;
  }

  // ---- Jobs & Applications routes ----
  app.get('/jobs/', requireLogin, async (req: AuthedRequest, res: Response) => {
    const q = String(req.query.q || '').trim();
    const r = getOrCreateUserResume(req.currentUser!);
    const hasCityParam = Object.prototype.hasOwnProperty.call(req.query, 'city');
    const city = hasCityParam ? String(req.query.city || '').trim() : (r.city || '').trim();
    const radius = String(req.query.radius || 'all').trim();
    const jobType = String(req.query.job_type || 'All').trim();
    const sort = String(req.query.sort || 'best').trim();

    const latRaw = Number.parseFloat(String(req.query.lat || ''));
    const lngRaw = Number.parseFloat(String(req.query.lng || ''));
    const lat = Number.isFinite(latRaw) ? latRaw : null;
    const lng = Number.isFinite(lngRaw) ? lngRaw : null;

    const userApps = applications.filter((a) => a.userId === req.currentUser!.id);
    const results = buildJobMatches(r, userApps, {
      q,
      city,
      lat,
      lng,
      radius,
      jobType,
      sort,
    });

    const userSkills = new Set(
      (r.skills || '')
        .split(',')
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    );

    const appId = process.env.ADZUNA_APP_ID;
    const appKey = process.env.ADZUNA_APP_KEY;
    if (appId && appKey) {
      const term = q || r.target_role || 'graduate';
      const country = process.env.ADZUNA_COUNTRY || 'gb';
      const params = new URLSearchParams({
        app_id: appId,
        app_key: appKey,
        results_per_page: '10',
        what: term,
        'content-type': 'application/json',
      });
      try {
        const resp = await fetch(
          `https://api.adzuna.com/v1/api/jobs/${encodeURIComponent(country)}/search/1?${params.toString()}`,
          { headers: { 'User-Agent': 'SmartCareer/1.0' }, signal: AbortSignal.timeout(6000) },
        );
        if (!resp.ok) throw new Error('Adzuna fetch failed');
        const data = (await resp.json()) as {
          results?: Array<{
            title?: string;
            description?: string;
            location?: { display_name?: string };
            company?: { display_name?: string };
            redirect_url?: string;
          }>;
        };
        for (const item of data.results || []) {
          const title = item.title || '';
          const desc = item.description || '';
          const loc = item.location?.display_name || '';
          const company = item.company?.display_name || 'Employer';
          const text = `${title} ${desc}`.toLowerCase();
          const matched = Array.from(userSkills).filter((s) => text.includes(s)).sort();
          const score = Math.round((100 * matched.length) / Math.max(1, userSkills.size));
          results.push({
            job: {
              id: null,
              title,
              company,
              location: loc,
              job_type: 'External',
              stipend: '',
              description: desc.slice(0, 500),
              required_skills: matched.join(', '),
              source: 'Adzuna',
              url: item.redirect_url || '',
              createdAt: new Date(),
            },
            score,
            matches: matched,
            missing: [],
            distanceKm: null,
            isRemote: loc.toLowerCase().includes('remote'),
            sameCity: Boolean(city) && loc.toLowerCase().includes(city.toLowerCase()),
            tracked: false,
          });
        }
      } catch {
        flash(req, 'Live job feed could not be reached. Showing available local listings.', 'warning');
      }
    }

    const googleCseId = (process.env.GOOGLE_CSE_ID || '').trim();
    const cityOptions = Array.from(new Set(Object.values(CITY_COORDS).map((c) => c.label))).sort();
    res.render('jobs.html', {
      results,
      q,
      city,
      lat,
      lng,
      radius,
      job_type: jobType,
      sort,
      city_options: cityOptions,
      resume_skills_count: userSkills.size,
      google_cse_id: googleCseId,
    });
  });

  app.post('/jobs/add-skill', requireLogin, verifyCsrf, (req: AuthedRequest, res: Response) => {
    const skill = String(req.body.skill || '').trim();
    const r = getOrCreateUserResume(req.currentUser!);
    if (skill) {
      const existing = (r.skills || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      if (!existing.some((s) => s.toLowerCase() === skill.toLowerCase())) {
        existing.push(skill);
        r.skills = existing.join(', ');
        r.updatedAt = new Date();
        flash(req, `Added "${skill}" to your resume skills.`, 'success');
      }
    }
    const back = String(req.body.return_to || '/jobs/');
    res.redirect(back.startsWith('/') && !back.startsWith('//') ? back : '/jobs/');
  });

  app.post('/jobs/:job_id/apply', requireLogin, verifyCsrf, (req: AuthedRequest, res: Response) => {
    const jobId = Number(req.params.job_id);
    const job = jobs.find((j) => j.id === jobId);
    if (!job) {
      res.status(404).send('Job not found');
      return;
    }
    const existing = applications.find(
      (a) => a.userId === req.currentUser!.id && a.jobId === job.id,
    );
    if (!existing) {
      createApplication({
        userId: req.currentUser!.id,
        jobId: job.id,
        company: job.company,
        title: job.title,
        url: job.url,
        status: 'Interested',
      });
      flash(req, 'Added to your tracker.', 'success');
    }
    const back = String(req.body.return_to || '/jobs/');
    res.redirect(back.startsWith('/') && !back.startsWith('//') ? back : '/jobs/');
  });

  app.get('/jobs/applications', requireLogin, (req: AuthedRequest, res: Response) => {
    const userApps = applications
      .filter((a) => a.userId === req.currentUser!.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    res.render('applications.html', { apps: userApps, stages: STAGES });
  });

  app.get('/jobs/applications.csv', requireLogin, (req: AuthedRequest, res: Response) => {
    const userApps = applications.filter((a) => a.userId === req.currentUser!.id);
    const lines = [['Company', 'Role', 'Status', 'URL', 'Notes', 'Interview date'].join(',')];
    for (const a of userApps) {
      lines.push(
        [a.company, a.title, a.status, a.url, a.notes, a.interview_date || '']
          .map(csvEscape)
          .join(','),
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=applications.csv');
    res.send(lines.join('\r\n'));
  });

  app.post('/jobs/applications/:app_id', requireLogin, verifyCsrf, (req: AuthedRequest, res: Response) => {
    const appId = Number(req.params.app_id);
    const record = applications.find(
      (a) => a.id === appId && a.userId === req.currentUser!.id,
    );
    if (!record) {
      res.status(404).send('Application not found');
      return;
    }
    const stage = String(req.body.status || '');
    if (STAGES.includes(stage)) {
      record.status = stage;
    }
    record.notes = String(req.body.notes || '').slice(0, 3000);
    const d = String(req.body.interview_date || '').trim();
    if (!d) {
      record.interview_date = null;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d))) {
      record.interview_date = d;
    } else {
      flash(req, 'Interview date was invalid.', 'warning');
    }
    res.redirect('/jobs/applications');
  });

  app.post('/jobs/applications/:app_id/delete', requireLogin, verifyCsrf, (req: AuthedRequest, res: Response) => {
    const appId = Number(req.params.app_id);
    const idx = applications.findIndex(
      (a) => a.id === appId && a.userId === req.currentUser!.id,
    );
    if (idx === -1) {
      res.status(404).send('Application not found');
      return;
    }
    applications.splice(idx, 1);
    res.redirect('/jobs/applications');
  });

  // ---- Career routes ----
  app.get('/career/interview', requireLogin, (req: AuthedRequest, res: Response) => {
    const category = String(req.query.category || 'HR');
    const questions = QUESTIONS[category] || QUESTIONS.HR;
    res.render('interview.html', {
      banks: QUESTIONS,
      category: QUESTIONS[category] ? category : 'HR',
      questions,
    });
  });

  app.get('/career/skills', requireLogin, (req: AuthedRequest, res: Response) => {
    const r = getOrCreateUserResume(req.currentUser!);
    const current = new Set(
      (r.skills || '')
        .split(',')
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    );
    const role = (r.target_role || '').toLowerCase();
    const matchedKey = Object.keys(SKILL_TARGETS).find((k) => role.includes(k));
    const suggested = matchedKey ? SKILL_TARGETS[matchedKey] : [];
    const matched = suggested.filter((s) => current.has(s)).sort();
    const missing = suggested.filter((s) => !current.has(s)).sort();
    const score = suggested.length
      ? Math.round((100 * matched.length) / Math.max(1, suggested.length))
      : 0;
    res.render('skills.html', {
      matched,
      missing,
      score,
      role: r.target_role || 'Choose a target role',
      supported: Boolean(matchedKey),
    });
  });

  // ---- Account routes ----
  app.get('/account/', requireLogin, (_req: AuthedRequest, res: Response) => {
    res.render('account.html');
  });

  app.get('/account/export.json', requireLogin, (req: AuthedRequest, res: Response) => {
    const user = req.currentUser!;
    const r = getOrCreateUserResume(user);
    const userApps = applications.filter((a) => a.userId === user.id);
    const data = {
      email: user.email,
      created_at: user.createdAt.toISOString(),
      resume: {
        full_name: r.full_name,
        phone: r.phone,
        city: r.city,
        target_role: r.target_role,
        linkedin: r.linkedin,
        github: r.github,
        portfolio: r.portfolio,
        summary: r.summary,
        education: r.education,
        skills: r.skills,
        projects: r.projects,
        experience: r.experience,
        certifications: r.certifications,
        template: r.template,
      },
      applications: userApps.map((a) => ({
        company: a.company,
        title: a.title,
        url: a.url,
        status: a.status,
        notes: a.notes,
        interview_date: a.interview_date,
      })),
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename=smart-career-data.json');
    res.send(JSON.stringify(data, null, 2));
  });

  app.post('/account/delete', requireLogin, verifyCsrf, (req: AuthedRequest, res: Response) => {
    if (String(req.body.confirm || '') !== 'DELETE') {
      flash(req, 'Type DELETE exactly to confirm account deletion.', 'warning');
      res.redirect('/account/');
      return;
    }
    const userId = req.currentUser!.id;
    req.session.userId = undefined;
    deleteUserAndRecords(userId);
    flash(req, 'Your account and linked resume/application records were deleted.', 'success');
    res.redirect('/');
  });

  app.get('/account/forgot-password', (_req: AuthedRequest, res: Response) => {
    res.render('forgot.html');
  });

  app.post('/account/forgot-password', verifyCsrf, (req: AuthedRequest, res: Response) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const user = findUserByEmail(email);
    if (user && process.env.SMTP_HOST && process.env.MAIL_FROM) {
      // Signed token ready for SMTP integration when configured
      signResetToken(user.email);
    }
    res.render('forgot.html', { sent: true });
  });

  app.get('/account/reset/:token', (req: AuthedRequest, res: Response) => {
    const email = verifyResetToken(String(req.params.token || ''));
    if (!email) {
      res.status(400).render('reset.html', { error: 'This reset link is invalid or expired.' });
      return;
    }
    res.render('reset.html', { token: req.params.token });
  });

  app.post('/account/reset/:token', verifyCsrf, (req: AuthedRequest, res: Response) => {
    const token = String(req.params.token || '');
    const email = verifyResetToken(token);
    if (!email) {
      res.status(400).render('reset.html', { error: 'This reset link is invalid or expired.' });
      return;
    }
    const password = String(req.body.password || '');
    if (password.length < 10) {
      res.render('reset.html', { error: 'Use at least 10 characters.', token });
      return;
    }
    const user = findUserByEmail(email);
    if (user) {
      updateUserPassword(user, password);
      flash(req, 'Password updated. Sign in with your new password.', 'success');
      res.redirect('/login');
      return;
    }
    res.render('reset.html', { token });
  });

  // ---- Admin routes ----
  app.get('/admin/setup', (req: AuthedRequest, res: Response) => {
    if (isAdminEnvConfigured() || hasAdminUser()) {
      flash(req, 'Admin account is already configured. Please sign in.', 'info');
      res.redirect('/login');
      return;
    }
    res.render('admin_setup.html', { email: '', errors: [] });
  });

  app.post('/admin/setup', verifyCsrf, (req: AuthedRequest, res: Response) => {
    if (isAdminEnvConfigured() || hasAdminUser()) {
      res.status(403).send('Admin account has already been configured.');
      return;
    }
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const confirm = String(req.body.confirm || '');
    const errors: string[] = [];

    if (!email || !isValidEmail(email) || email.length > 254) {
      errors.push('Enter a valid admin email address.');
    }
    if (password.length < 10) {
      errors.push('Use a password with at least 10 characters.');
    }
    if (password !== confirm) {
      errors.push('Password confirmation does not match.');
    }
    if (findUserByEmail(email)) {
      errors.push('An account with that email already exists.');
    }

    if (errors.length > 0) {
      res.status(400).render('admin_setup.html', { email, errors });
      return;
    }

    const admin = createUser(email, password, 'admin');
    req.session.userId = admin.id;
    flash(req, 'Admin account created and locked. Welcome to your console.', 'success');
    res.redirect('/dashboard');
  });

  function filterStudentSummaries(req: Request) {
    const q = String(req.query.q || '').trim();
    const qLower = q.toLowerCase();
    const statusFilter = String(req.query.status || 'all').trim();
    const stageFilter = String(req.query.stage || 'all').trim();

    let list = buildStudentSummaries();
    if (qLower) {
      list = list.filter(
        (u) =>
          u.email.toLowerCase().includes(qLower) ||
          (u.resume?.full_name || '').toLowerCase().includes(qLower) ||
          (u.resume?.city || '').toLowerCase().includes(qLower) ||
          (u.resume?.target_role || '').toLowerCase().includes(qLower) ||
          (u.resume?.skills || '').toLowerCase().includes(qLower),
      );
    }
    if (statusFilter !== 'all') {
      list = list.filter((u) => u.status_key === statusFilter);
    }
    if (stageFilter !== 'all') {
      list = list.filter((u) =>
        applications.some((a) => a.userId === u.id && a.status === stageFilter),
      );
    }
    return { list, q, statusFilter, stageFilter };
  }

  app.get('/admin/students', requireAdmin, (req: AuthedRequest, res: Response) => {
    const { list, q, statusFilter, stageFilter } = filterStudentSummaries(req);
    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const total = list.length;
    const pages = Math.max(1, Math.ceil(total / 50));
    const paged = list.slice((page - 1) * 50, page * 50);

    res.render('admin_students.html', {
      students: paged,
      q,
      status_filter: statusFilter,
      stage_filter: stageFilter,
      stages: STAGES,
      page,
      total,
      pages,
    });
  });

  app.get('/admin/resumes', requireAdmin, (req: AuthedRequest, res: Response) => {
    const { list, q, statusFilter, stageFilter } = filterStudentSummaries(req);
    res.render('admin_resumes.html', {
      students: list,
      q,
      status_filter: statusFilter,
      stage_filter: stageFilter,
      stages: STAGES,
      total: list.length,
    });
  });

  app.post('/admin/students/seed-demo', requireAdmin, verifyCsrf, (req: AuthedRequest, res: Response) => {
    const added = seedDemoStudents();
    if (added > 0) {
      flash(req, `Loaded ${added} fictional demo student profiles and applications.`, 'success');
    } else {
      flash(req, 'Demo student profiles are already present.', 'info');
    }
    res.redirect('/admin/students');
  });

  app.get('/admin/students/export-all.csv', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const headers = [
      'email',
      'type',
      'full_name',
      'phone',
      'city',
      'target_role',
      'completion_pct',
      'ats_score',
      'applications_count',
      'latest_stage',
      'skills',
      'education',
      'projects',
      'experience',
      'certifications',
      'template',
    ];
    const lines = [headers.join(',')];
    for (const s of buildStudentSummaries()) {
      const r = s.resume;
      lines.push(
        [
          s.email,
          s.is_demo ? 'DEMO' : 'Student',
          r?.full_name || '',
          r?.phone || '',
          r?.city || '',
          r?.target_role || '',
          String(s.completion),
          String(s.ats_score),
          String(s.apps_count),
          s.latest_stage,
          r?.skills || '',
          r?.education || '',
          r?.projects || '',
          r?.experience || '',
          r?.certifications || '',
          r?.template || '',
        ]
          .map(csvEscape)
          .join(','),
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=smart-career-all-students.csv');
    res.send(`\uFEFF${lines.join('\r\n')}`);
  });

  app.get('/admin/students/export-demo.csv', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const fields: Array<keyof Resume | 'email'> = [
      'email',
      'full_name',
      'phone',
      'city',
      'target_role',
      'summary',
      'education',
      'skills',
      'projects',
      'experience',
      'certifications',
      'template',
    ];
    const demoUsers = Array.from(users.values())
      .filter(
        (u) =>
          u.role === 'student' &&
          u.email.startsWith('demo.') &&
          u.email.endsWith('@example.test'),
      )
      .sort((a, b) => a.email.localeCompare(b.email));

    const lines = [fields.join(',')];
    for (const u of demoUsers) {
      const r = resumesByUserId.get(u.id);
      if (!r) continue;
      const row = fields.map((f) => {
        const raw = f === 'email' ? u.email : String(r[f] || '');
        return csvEscape(raw);
      });
      lines.push(row.join(','));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=smart-career-demo-resumes.csv');
    res.send(`\uFEFF${lines.join('\r\n')}`);
  });

  app.post(
    '/admin/students/import-demo.csv',
    requireAdmin,
    upload.single('file'),
    verifyCsrf,
    (req: AuthedRequest, res: Response) => {
      const uploaded = req.file;
      if (!uploaded || !uploaded.originalname.toLowerCase().endsWith('.csv')) {
        flash(req, 'Choose a .csv file to import.', 'warning');
        res.redirect('/admin/students');
        return;
      }

      try {
        const rows = parseCsvRows(uploaded.buffer.toString('utf-8'));
        if (rows.length === 0) {
          flash(req, 'CSV needs email and full_name columns. Download the example CSV format from this page.', 'danger');
          res.redirect('/admin/students');
          return;
        }
        const headers = rows[0].map((h) => h.trim().toLowerCase());
        if (!headers.includes('email') || !headers.includes('full_name')) {
          flash(req, 'CSV needs email and full_name columns. Download the example CSV format from this page.', 'danger');
          res.redirect('/admin/students');
          return;
        }

        const limits: Record<string, number> = {
          full_name: 120,
          phone: 40,
          city: 100,
          target_role: 120,
          summary: 2000,
          education: 3000,
          skills: 2000,
          projects: 4000,
          experience: 4000,
          certifications: 2000,
          template: 40,
        };

        let created = 0;
        let updated = 0;
        let skipped = 0;

        for (let i = 1; i < rows.length; i += 1) {
          if (i > 1000) {
            skipped += 1;
            continue;
          }
          const rawRow = rows[i];
          if (rawRow.every((c) => !c.trim())) continue;

          const values: Record<string, string> = {};
          headers.forEach((h, idx) => {
            if (h) values[h] = (rawRow[idx] || '').trim();
          });

          const email = (values.email || '').toLowerCase();
          if (!email.startsWith('demo.') || !email.endsWith('@example.test') || /\s/.test(email)) {
            skipped += 1;
            continue;
          }

          if (
            !values.full_name ||
            Object.entries(limits).some(([k, max]) => (values[k] || '').length > max)
          ) {
            skipped += 1;
            continue;
          }

          let user = findUserByEmail(email);
          const isNew = !user;
          if (!user) {
            user = createUser(email, crypto.randomBytes(24).toString('hex'), 'student');
          } else if (user.role !== 'student') {
            skipped += 1;
            continue;
          }

          const resume = getOrCreateUserResume(user);
          for (const field of Object.keys(limits)) {
            if (field === 'template') {
              const t = values[field] || '';
              resume.template = TEMPLATES.includes(t) ? t : 'ATS Classic';
            } else {
              let val = values[field] || '';
              if (field === 'full_name' && !val.endsWith(' (DEMO)')) {
                val = `${val.slice(0, 112).trimEnd()} (DEMO)`;
              }
              (resume as unknown as Record<string, string>)[field] = val;
            }
          }
          if (!resume.summary.startsWith('SYNTHETIC DEMO PROFILE')) {
            resume.summary = `SYNTHETIC DEMO PROFILE — fictional record for demonstration only. ${resume.summary}`.trim();
          }

          if (isNew) created += 1;
          else updated += 1;
        }

        flash(
          req,
          `CSV import complete: ${created} created, ${updated} updated, ${skipped} skipped. Only synthetic demo addresses are accepted.`,
          'success',
        );
      } catch {
        flash(req, 'Import failed; no CSV changes were saved.', 'danger');
      }

      res.redirect('/admin/students');
    },
  );

  app.get('/admin/students/:user_id/download.pdf', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const userId = Number(req.params.user_id);
    const student = users.get(userId);
    if (!student || student.role !== 'student') {
      res.status(404).send('Student not found');
      return;
    }
    const r = getOrCreateUserResume(student);
    const buffer = await generatePdfBuffer(r, student);
    const safeName = (r.full_name || `student-${student.id}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${safeName}.pdf`);
    res.send(buffer);
  });

  app.get('/admin/students/:user_id/download.docx', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const userId = Number(req.params.user_id);
    const student = users.get(userId);
    if (!student || student.role !== 'student') {
      res.status(404).send('Student not found');
      return;
    }
    const r = getOrCreateUserResume(student);
    const buffer = await generateDocxBuffer(r, student);
    const safeName = (r.full_name || `student-${student.id}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader('Content-Disposition', `attachment; filename=${safeName}.docx`);
    res.send(buffer);
  });

  app.get('/admin/students/:user_id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const userId = Number(req.params.user_id);
    const student = users.get(userId);
    if (!student || student.role !== 'student') {
      res.status(404).send('Student not found');
      return;
    }
    const r = resumesByUserId.get(student.id) || null;
    const studentApps = applications
      .filter((a) => a.userId === student.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const ats = r ? analyzeResume(r, student) : null;
    const completion = computeCompletion(r);
    res.render('admin_student_resume.html', {
      student: {
        ...student,
        created_at_formatted: formatDateDdMonYyyy(student.createdAt),
      },
      r,
      ats,
      completion,
      student_apps: studentApps,
    });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const app = createApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`Smart Career running on http://0.0.0.0:${port}`);
  });
}
