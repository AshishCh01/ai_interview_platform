import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { PageSkeleton } from '@/components/shared';
import ProtectedRoute from './components/ProtectedRoute';

const Landing = lazy(() => import('./pages/Landing'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const InterviewLobby = lazy(() => import('./pages/InterviewLobby'));
const CompanySelection = lazy(() => import('./pages/CompanySelection'));
const AIInterviewRoom = lazy(() => import('./pages/AIInterviewRoom'));
const PracticeInterview = lazy(() => import('./pages/PracticeInterview'));
const InterviewHistory = lazy(() => import('./pages/InterviewHistory'));
const CodingProblems = lazy(() => import('./pages/CodingProblems'));
const StoryVault = lazy(() => import('./pages/StoryVault'));
const EmotionDetection = lazy(() => import('./pages/EmotionDetection'));
const ResumeUpload = lazy(() => import('./pages/ResumeUpload'));
const ResumeAnalysis = lazy(() => import('./pages/ResumeAnalysis'));
const ConfidenceAnalysis = lazy(() => import('./pages/ConfidenceAnalysis'));
const Roadmap = lazy(() => import('./pages/Roadmap'));
const JobMatching = lazy(() => import('./pages/JobMatching'));
const StyleGuide = lazy(() => import('./pages/StyleGuide'));

function PageLoader() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <PageSkeleton />
    </div>
  );
}

function AppRoutes() {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader />;

  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={user ? <Navigate to="/dashboard" /> : <Login />} />
        <Route path="/register" element={user ? <Navigate to="/dashboard" /> : <Register />} />
        <Route path="/style-guide" element={<StyleGuide />} />
        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/ai-interview" element={<ProtectedRoute><InterviewLobby /></ProtectedRoute>} />
        <Route path="/company-prep" element={<ProtectedRoute><CompanySelection /></ProtectedRoute>} />
        <Route path="/ai-interview/:roundType" element={<ProtectedRoute><AIInterviewRoom /></ProtectedRoute>} />
        <Route path="/practice-interview" element={<ProtectedRoute><PracticeInterview /></ProtectedRoute>} />
        <Route path="/interview-history" element={<ProtectedRoute><InterviewHistory /></ProtectedRoute>} />
        <Route path="/coding" element={<ProtectedRoute><CodingProblems /></ProtectedRoute>} />
        <Route path="/emotion" element={<ProtectedRoute><EmotionDetection /></ProtectedRoute>} />
        <Route path="/confidence" element={<ProtectedRoute><ConfidenceAnalysis /></ProtectedRoute>} />
        <Route path="/resume" element={<ProtectedRoute><ResumeUpload /></ProtectedRoute>} />
        <Route path="/resume/:id/analysis" element={<ProtectedRoute><ResumeAnalysis /></ProtectedRoute>} />
        <Route path="/roadmap" element={<ProtectedRoute><Roadmap /></ProtectedRoute>} />
        <Route path="/job-matching" element={<ProtectedRoute><JobMatching /></ProtectedRoute>} />
        <Route path="/story-vault" element={<ProtectedRoute><StoryVault /></ProtectedRoute>} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <TooltipProvider delayDuration={200}>
          <AuthProvider>
            <AppRoutes />
            <Toaster position="bottom-right" />
          </AuthProvider>
        </TooltipProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
