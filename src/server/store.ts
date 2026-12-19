import crypto from 'node:crypto';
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

  seedDemoStudents();
}

export function isAdminEnvConfigured(): boolean {
  return Boolean(process.env.ADMIN_EMAIL?.trim() && process.env.ADMIN_PASSWORD?.trim());
}

export function hasAdminUser(): boolean {
  for (const user of users.values()) {
    if (user.role === 'admin') return true;
  }
  return false;
}

export function seedDemoStudents(): number {
  const existingDemo = Array.from(users.values()).some(
    (u) => u.role === 'student' && u.email.startsWith('demo.student') && u.email.endsWith('@example.test'),
  );
  if (existingDemo) return 0;

  const demoProfiles: Array<{
    email: string;
    full_name: string;
    phone: string;
    city: string;
    target_role: string;
    summary: string;
    education: string;
    skills: string;
    projects: string;
    experience: string;
    certifications: string;
    template: string;
    status: string;
    jobIndex: number;
  }> = [
    {
      email: 'demo.student0001@example.test',
      full_name: 'Aarav Kulkarni (DEMO)',
      phone: '0000000001',
      city: 'Pune',
      target_role: 'Python Developer',
      summary: 'SYNTHETIC DEMO PROFILE — Final-year B.Tech Computer Science student focused on Python, Flask APIs, and SQL-backed portals.',
      education: 'B.Tech Computer Science, Northstar College of Technology, 2026',
      skills: 'Python, Flask, SQL, REST API, Git, HTML',
      projects: 'Built a campus library loan tracker with Flask and SQLite.',
      experience: 'SYNTHETIC DEMO — Coding club mentor organizing weekly Python practice sessions.',
      certifications: 'SQL Fundamentals (Demo)',
      template: 'Technical Developer',
      status: 'Interview Scheduled',
      jobIndex: 0,
    },
    {
      email: 'demo.student0002@example.test',
      full_name: 'Diya Deshmukh (DEMO)',
      phone: '0000000002',
      city: 'Nagpur',
      target_role: 'Data Analyst',
      summary: 'SYNTHETIC DEMO PROFILE — B.Sc Statistics graduate passionate about Excel modeling, SQL dashboards, and Power BI storytelling.',
      education: 'B.Sc Statistics, Maple Technical College, 2025',
      skills: 'Excel, SQL, Python, Power BI, Statistics, Data Visualization',
      projects: 'Analyzed fictional retail sales data and created a monthly KPI dashboard.',
      experience: 'SYNTHETIC DEMO — Research assistant preparing classroom charts.',
      certifications: 'Data Visualization Foundations (Demo)',
      template: 'Data Analyst',
      status: 'Shortlisted',
      jobIndex: 1,
    },
    {
      email: 'demo.student0003@example.test',
      full_name: 'Rohan Nair (DEMO)',
      phone: '0000000003',
      city: 'Mumbai',
      target_role: 'Web Developer',
      summary: 'SYNTHETIC DEMO PROFILE — BCA student building responsive interfaces with semantic HTML, CSS, JavaScript, and React.',
      education: 'BCA, Riverside School of Business, 2026',
      skills: 'HTML, CSS, JavaScript, React, Git, Accessibility',
      projects: 'Designed a mobile-friendly portfolio site and event registration form.',
      experience: 'SYNTHETIC DEMO — Web team volunteer for annual college fest.',
      certifications: 'Web Accessibility Fundamentals (Demo)',
      template: 'Modern Professional',
      status: 'Offer Received',
      jobIndex: 2,
    },
    {
      email: 'demo.student0004@example.test',
      full_name: 'Meera Joshi (DEMO)',
      phone: '0000000004',
      city: 'Pune',
      target_role: 'Full-Stack Developer',
      summary: 'SYNTHETIC DEMO PROFILE — B.Tech IT student comfortable with JavaScript, Node.js, Python, and relational databases.',
      education: 'B.Tech Information Technology, Cedar Valley Institute, 2026',
      skills: 'HTML, CSS, JavaScript, Node.js, SQL, Git, Python',
      projects: 'Built a student study planner with task tracking and exportable notes.',
      experience: 'SYNTHETIC DEMO — Peer code reviewer for semester capstone projects.',
      certifications: 'Full-Stack Foundations (Demo)',
      template: 'Technical Developer',
      status: 'Applied',
      jobIndex: 3,
    },
    {
      email: 'demo.student0005@example.test',
      full_name: 'Kabir Verma (DEMO)',
      phone: '0000000005',
      city: 'Bengaluru',
      target_role: 'Python Developer',
      summary: 'SYNTHETIC DEMO PROFILE — Early-career backend learner practicing automated testing, REST APIs, and clean Python code.',
      education: 'B.Sc Computer Science, Lakeside University, 2026',
      skills: 'Python, Testing, Git, REST API, SQL',
      projects: 'Wrote automated smoke tests for a sample login and registration API.',
      experience: 'SYNTHETIC DEMO — Lab assistant helping freshmen debug Python scripts.',
      certifications: 'Testing Basics Workshop (Demo)',
      template: 'ATS Classic',
      status: 'Assessment',
      jobIndex: 6,
    },
    {
      email: 'demo.student0006@example.test',
      full_name: 'Ananya Patil (DEMO)',
      phone: '0000000006',
      city: 'Nagpur',
      target_role: 'Web Developer',
      summary: 'SYNTHETIC DEMO PROFILE — B.Des & Frontend student focused on accessible layouts, Figma wireframes, and CSS systems.',
      education: 'B.Des Interaction Design, Hillview Institute of Design, 2026',
      skills: 'HTML, CSS, JavaScript, Figma, Accessibility',
      projects: 'Redesigned a mock course discovery page after peer usability feedback.',
      experience: 'SYNTHETIC DEMO — Design club lead.',
      certifications: 'UI Prototyping Essentials (Demo)',
      template: 'Creative Resume',
      status: 'Interview Completed',
      jobIndex: 8,
    },
    {
      email: 'demo.student0007@example.test',
      full_name: 'Siddharth Rao (DEMO)',
      phone: '',
      city: 'Hyderabad',
      target_role: 'Data Analyst',
      summary: 'SYNTHETIC DEMO PROFILE — B.Com student developing spreadsheet and SQL reporting skills.',
      education: 'B.Com, Cedar Valley Institute, 2027',
      skills: 'Excel, SQL, Communication',
      projects: '',
      experience: '',
      certifications: '',
      template: 'Fresher Resume',
      status: 'Interested',
      jobIndex: 12,
    },
    {
      email: 'demo.student0008@example.test',
      full_name: 'Priya Menon (DEMO)',
      phone: '0000000008',
      city: 'Kochi',
      target_role: 'Business & Operations Analyst',
      summary: 'SYNTHETIC DEMO PROFILE — BBA student combining structured communication, spreadsheet dashboards, and SQL basics.',
      education: 'BBA, Riverside School of Business, 2026',
      skills: 'Excel, SQL, Communication, Presentation, Power BI',
      projects: 'Prepared a mock event budget tracker and weekly summary deck.',
      experience: 'SYNTHETIC DEMO — Operations coordinator for student seminar.',
      certifications: 'Spreadsheet Essentials (Demo)',
      template: 'Business and Management',
      status: 'Application Viewed',
      jobIndex: 4,
    },
    {
      email: 'demo.student0009@example.test',
      full_name: 'Vikram Iyer (DEMO)',
      phone: '0000000009',
      city: 'Chennai',
      target_role: 'Python Developer',
      summary: 'SYNTHETIC DEMO PROFILE — M.Sc Data Science student interested in Linux automation, Python scripting, and SQL analytics.',
      education: 'M.Sc Data Science, Lakeside University, 2025',
      skills: 'Python, SQL, Git, REST API, Communication',
      projects: 'Automated daily CSV validation reports using Python scripts.',
      experience: 'SYNTHETIC DEMO — Teaching assistant for introductory SQL lab.',
      certifications: 'Cloud & Linux Basics (Demo)',
      template: 'Academic Resume',
      status: 'Applied',
      jobIndex: 9,
    },
    {
      email: 'demo.student0010@example.test',
      full_name: 'Neha Sharma (DEMO)',
      phone: '0000000010',
      city: 'Delhi NCR',
      target_role: 'Full-Stack Developer',
      summary: 'SYNTHETIC DEMO PROFILE — Graduate engineer building student-friendly web tools with Python, Flask, and JavaScript.',
      education: 'B.Tech Computer Science, Northstar College of Technology, 2025',
      skills: 'Python, Flask, JavaScript, SQL, Git, HTML, CSS',
      projects: 'Created an expense tracker prototype with categories and CSV export.',
      experience: 'SYNTHETIC DEMO — Mock internship sprint lead.',
      certifications: 'Project Communication Basics (Demo)',
      template: 'Modern Professional',
      status: 'Shortlisted',
      jobIndex: 10,
    },
  ];

  let count = 0;
  for (const profile of demoProfiles) {
    if (findUserByEmail(profile.email)) continue;
    const user = createUser(profile.email, cryptoRandomPassword(), 'student');
    const resume = resumesByUserId.get(user.id);
    if (resume) {
      resume.full_name = profile.full_name;
      resume.phone = profile.phone;
      resume.city = profile.city;
      resume.target_role = profile.target_role;
      resume.summary = profile.summary;
      resume.education = profile.education;
      resume.skills = profile.skills;
      resume.projects = profile.projects;
      resume.experience = profile.experience;
      resume.certifications = profile.certifications;
      resume.template = profile.template;
      resume.updatedAt = new Date();
    }
    const job = jobs[profile.jobIndex % jobs.length];
    if (job) {
      createApplication({
        userId: user.id,
        jobId: job.id,
        company: job.company,
        title: job.title,
        url: job.url,
        status: profile.status,
        notes: 'SYNTHETIC DEMO APPLICATION — classroom demonstration record.',
      });
    }
    count += 1;
  }
  return count;
}

function cryptoRandomPassword(): string {
  return crypto.randomBytes(24).toString('hex');
}
