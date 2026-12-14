import bcrypt from 'bcryptjs';
import type { Application, Job, Resume, User, UserRole } from './types.js';

let nextUserId = 1;
let nextResumeId = 1;
let nextJobId = 1;
let nextApplicationId = 1;

export const users = new Map<number, User>();
export const resumesByUserId = new Map<number, Resume>();
export const jobs: Job[] = [];
export const applications: Application[] = [];

export const CITY_COORDS: Record<string, { label: string; lat: number; lng: number }> = {
  pune: { label: 'Pune', lat: 18.5204, lng: 73.8567 },
  mumbai: { label: 'Mumbai', lat: 19.076, lng: 72.8777 },
  bengaluru: { label: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
  bangalore: { label: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
  hyderabad: { label: 'Hyderabad', lat: 17.385, lng: 78.4867 },
  chennai: { label: 'Chennai', lat: 13.0827, lng: 80.2707 },
  delhi: { label: 'Delhi NCR', lat: 28.6139, lng: 77.209 },
  'delhi ncr': { label: 'Delhi NCR', lat: 28.6139, lng: 77.209 },
  noida: { label: 'Delhi NCR', lat: 28.5355, lng: 77.391 },
  gurugram: { label: 'Delhi NCR', lat: 28.4595, lng: 77.0266 },
  nagpur: { label: 'Nagpur', lat: 21.1458, lng: 79.0882 },
  kochi: { label: 'Kochi', lat: 9.9312, lng: 76.2673 },
  ahmedabad: { label: 'Ahmedabad', lat: 23.0225, lng: 72.5714 },
  jaipur: { label: 'Jaipur', lat: 26.9124, lng: 75.7873 },
  indore: { label: 'Indore', lat: 22.7196, lng: 75.8577 },
  coimbatore: { label: 'Coimbatore', lat: 11.0168, lng: 76.9558 },
};

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function resolveCityCoords(cityInput: string): { label: string; lat: number; lng: number } | null {
  const clean = cityInput.trim().toLowerCase();
  if (!clean) return null;
  if (CITY_COORDS[clean]) return CITY_COORDS[clean];
  for (const [k, coords] of Object.entries(CITY_COORDS)) {
    if (clean.includes(k) || k.includes(clean)) return coords;
  }
  return null;
}

export function createEmptyResume(userId: number): Resume {
  const resume: Resume = {
    id: nextResumeId++,
    userId,
    full_name: '',
    phone: '',
    city: '',
    target_role: '',
    linkedin: '',
    github: '',
    portfolio: '',
    summary: '',
    education: '',
    skills: '',
    projects: '',
    experience: '',
    certifications: '',
    template: 'ATS Classic',
    updatedAt: new Date(),
  };
  resumesByUserId.set(userId, resume);
  return resume;
}

export function findUserByEmail(email: string): User | undefined {
  const normalized = email.trim().toLowerCase();
  for (const user of users.values()) {
    if (user.email.toLowerCase() === normalized) {
      return user;
    }
  }
  return undefined;
}

export function createUser(email: string, plainPassword: string, role: UserRole = 'student'): User {
  const user: User = {
    id: nextUserId++,
    email: email.trim().toLowerCase(),
    passwordHash: bcrypt.hashSync(plainPassword, 10),
    role,
    createdAt: new Date(),
  };
  users.set(user.id, user);
  createEmptyResume(user.id);
  return user;
}

export function verifyPassword(user: User, plainPassword: string): boolean {
  return bcrypt.compareSync(plainPassword, user.passwordHash);
}

export function updateUserPassword(user: User, plainPassword: string): void {
  user.passwordHash = bcrypt.hashSync(plainPassword, 10);
}

export function deleteUserAndRecords(userId: number): void {
  users.delete(userId);
  resumesByUserId.delete(userId);
  for (let i = applications.length - 1; i >= 0; i -= 1) {
    if (applications[i].userId === userId) {
      applications.splice(i, 1);
    }
  }
}

export function createApplication(data: {
  userId: number;
  jobId: number | null;
  company: string;
  title: string;
  url: string;
  status?: string;
  notes?: string;
  interview_date?: string | null;
}): Application {
  const app: Application = {
    id: nextApplicationId++,
    userId: data.userId,
    jobId: data.jobId,
    company: data.company,
    title: data.title,
    url: data.url,
    status: data.status || 'Interested',
    notes: data.notes || '',
    interview_date: data.interview_date ?? null,
    createdAt: new Date(),
  };
  applications.push(app);
  return app;
}

export function seedInitialData(): void {
  if (jobs.length === 0) {
    const starterJobs: Array<{
      title: string;
      company: string;
      location: string;
      city_key: string;
      lat: number | null;
      lng: number | null;
      job_type: string;
      stipend: string;
      skills: string;
      description: string;
    }> = [
      {
        title: 'Junior Python Developer',
        company: 'Example Labs',
        location: 'Bengaluru',
        city_key: 'bengaluru',
        lat: 12.9716,
        lng: 77.5946,
        job_type: 'Fresher',
        stipend: '₹4.5–6.0 LPA (Demo)',
        skills: 'Python, Flask, SQL, REST API, Git',
        description: 'Build backend APIs, data scripts, and internal tools. Fictional demonstration listing. Verify vacancies with the employer.',
      },
      {
        title: 'Entry Level Data Analyst',
        company: 'Sample Analytics',
        location: 'Remote',
        city_key: 'remote',
        lat: null,
        lng: null,
        job_type: 'Full-time',
        stipend: '₹4.0–5.5 LPA (Demo)',
        skills: 'Excel, SQL, Python, Power BI, Statistics',
        description: 'Clean datasets, build weekly dashboards, and summarize business trends. Fictional demonstration listing.',
      },
      {
        title: 'Frontend Developer Intern',
        company: 'Demo Studio',
        location: 'Pune',
        city_key: 'pune',
        lat: 18.5204,
        lng: 73.8567,
        job_type: 'Internship',
        stipend: '₹15,000–22,000 / mo (Demo)',
        skills: 'HTML, CSS, JavaScript, React, Git',
        description: 'Create responsive student portals, accessible forms, and interactive UI components. Fictional demonstration listing.',
      },
      {
        title: 'Software Developer Trainee',
        company: 'Sahyadri Cloud Systems',
        location: 'Pune (Hinjewadi)',
        city_key: 'pune',
        lat: 18.5913,
        lng: 73.7389,
        job_type: 'Fresher',
        stipend: '₹4.2–5.8 LPA (Demo)',
        skills: 'Python, SQL, HTML, CSS, Git, Testing',
        description: 'Work with mentors on web portals, automated tests, and SQL reporting. Fictional demonstration listing.',
      },
      {
        title: 'Business & Operations Analyst Intern',
        company: 'HarborTech Solutions',
        location: 'Mumbai',
        city_key: 'mumbai',
        lat: 19.076,
        lng: 72.8777,
        job_type: 'Internship',
        stipend: '₹18,000 / mo (Demo)',
        skills: 'Excel, SQL, Communication, Presentation, Power BI',
        description: 'Support operations metrics, spreadsheet modeling, and weekly stakeholder decks. Fictional demonstration listing.',
      },
      {
        title: 'Full-Stack Web Developer (Fresher)',
        company: 'FinBridge Campus',
        location: 'Mumbai (Andheri)',
        city_key: 'mumbai',
        lat: 19.1136,
        lng: 72.8697,
        job_type: 'Fresher',
        stipend: '₹5.0–6.5 LPA (Demo)',
        skills: 'HTML, CSS, JavaScript, Node.js, SQL, Git',
        description: 'Build customer onboarding flows and REST endpoints. Fictional demonstration listing.',
      },
      {
        title: 'Junior QA & Automation Engineer',
        company: 'Deccan Digital',
        location: 'Hyderabad',
        city_key: 'hyderabad',
        lat: 17.385,
        lng: 78.4867,
        job_type: 'Fresher',
        stipend: '₹3.8–5.0 LPA (Demo)',
        skills: 'Python, Testing, SQL, Git, REST API',
        description: 'Write test cases, verify API responses, and automate smoke checks. Fictional demonstration listing.',
      },
      {
        title: 'Python & Data Science Intern',
        company: 'OrangeCity Tech',
        location: 'Nagpur',
        city_key: 'nagpur',
        lat: 21.1458,
        lng: 79.0882,
        job_type: 'Internship',
        stipend: '₹12,000–16,000 / mo (Demo)',
        skills: 'Python, SQL, Excel, Data Visualization, Git',
        description: 'Explore regional datasets and prototype Python Flask dashboards. Fictional demonstration listing.',
      },
      {
        title: 'Junior Web Designer & Developer',
        company: 'Vidarbha Interactive',
        location: 'Nagpur',
        city_key: 'nagpur',
        lat: 21.1498,
        lng: 79.0806,
        job_type: 'Fresher',
        stipend: '₹3.2–4.5 LPA (Demo)',
        skills: 'HTML, CSS, JavaScript, Figma, Accessibility',
        description: 'Build mobile-first landing pages and interactive UI prototypes. Fictional demonstration listing.',
      },
      {
        title: 'Cloud Support & Linux Associate',
        company: 'Coromandel Systems',
        location: 'Chennai',
        city_key: 'chennai',
        lat: 13.0827,
        lng: 80.2707,
        job_type: 'Fresher',
        stipend: '₹4.0–5.2 LPA (Demo)',
        skills: 'Python, Git, SQL, REST API, Communication',
        description: 'Monitor deployments, triage logs, and help automate health checks. Fictional demonstration listing.',
      },
      {
        title: 'Graduate Software Engineer',
        company: 'Yamuna Tech Works',
        location: 'Delhi NCR (Noida)',
        city_key: 'delhi',
        lat: 28.5355,
        lng: 77.391,
        job_type: 'Full-time',
        stipend: '₹5.0–7.0 LPA (Demo)',
        skills: 'Python, Flask, JavaScript, SQL, Git',
        description: 'Join an early-career engineering cohort building student & campus tools. Fictional demonstration listing.',
      },
      {
        title: 'Junior UI/UX & Frontend Intern',
        company: 'Malabar Labs',
        location: 'Kochi',
        city_key: 'kochi',
        lat: 9.9312,
        lng: 76.2673,
        job_type: 'Internship',
        stipend: '₹14,000 / mo (Demo)',
        skills: 'HTML, CSS, JavaScript, Figma, Accessibility',
        description: 'Conduct usability reviews and build clean responsive screens. Fictional demonstration listing.',
      },
      {
        title: 'Data Reporting Analyst (Fresher)',
        company: 'Sabarmati Insights',
        location: 'Ahmedabad',
        city_key: 'ahmedabad',
        lat: 23.0225,
        lng: 72.5714,
        job_type: 'Fresher',
        stipend: '₹3.6–4.8 LPA (Demo)',
        skills: 'Excel, SQL, Power BI, Statistics, Communication',
        description: 'Prepare recurring cohort analytics and clean CSV datasets. Fictional demonstration listing.',
      },
      {
        title: 'Remote Backend Python Intern',
        company: 'OpenCampus Collective',
        location: 'Remote',
        city_key: 'remote',
        lat: null,
        lng: null,
        job_type: 'Internship',
        stipend: '₹15,000 / mo (Demo)',
        skills: 'Python, Flask, REST API, Testing, Git',
        description: 'Contribute to open educational APIs with guided code reviews. Fictional demonstration listing.',
      },
    ];

    for (const j of starterJobs) {
      jobs.push({
        id: nextJobId++,
        title: j.title,
        company: j.company,
        location: j.location,
        city_key: j.city_key,
        lat: j.lat,
        lng: j.lng,
        job_type: j.job_type,
        stipend: j.stipend,
        required_skills: j.skills,
        description: j.description,
        source: 'Local demo data',
        url: 'https://example.com/careers',
        createdAt: new Date(),
      });
    }
  }

  const adminEmail = process.env.ADMIN_EMAIL?.trim();
  const adminPassword = process.env.ADMIN_PASSWORD?.trim();
  if (adminEmail && adminPassword && !findUserByEmail(adminEmail)) {
    createUser(adminEmail, adminPassword, 'admin');
  }
}
