export type UserRole = 'student' | 'admin' | 'placement';

export interface User {
  id: number;
  email: string;
  passwordHash: string;
  role: UserRole;
  createdAt: Date;
}

export interface Resume {
  id: number;
  userId: number;
  full_name: string;
  phone: string;
  city: string;
  target_role: string;
  linkedin: string;
  github: string;
  portfolio: string;
  summary: string;
  education: string;
  skills: string;
  projects: string;
  experience: string;
  certifications: string;
  template: string;
  updatedAt: Date;
}

export interface Job {
  id: number | null;
  title: string;
  company: string;
  location: string;
  city_key?: string;
  lat?: number | null;
  lng?: number | null;
  job_type?: 'Internship' | 'Fresher' | 'Full-time' | string;
  stipend?: string;
  required_skills: string;
  description: string;
  source: string;
  url: string;
  createdAt: Date;
}

export interface Application {
  id: number;
  userId: number;
  jobId: number | null;
  company: string;
  title: string;
  url: string;
  status: string;
  notes: string;
  interview_date: string | null;
  createdAt: Date;
}

export interface AtsAnalysis {
  score: number;
  categories: Record<string, number>;
  suggestions: string[];
  note: string;
}
