import { Navigate, Route, Routes } from 'react-router-dom'
import { ErrorState } from './design-system/States'
import { FullScreenSpinner } from './design-system/Spinner'
import { AppShell } from './layout/AppShell'
import { ALL_MENU_ITEMS } from './layout/menu'
import { AbsenceJustificationPage } from './attendance/pages/AbsenceJustificationPage'
import { AttendanceTrackingPage } from './attendance/pages/AttendanceTrackingPage'
import { LessonAttendancePage } from './attendance/pages/LessonAttendancePage'
import { AcademicStructurePage } from './academic/pages/AcademicStructurePage'
import { CoursesPage } from './academic/pages/CoursesPage'
import { OfferingsPage } from './academic/pages/OfferingsPage'
import { SubjectsPage } from './academic/pages/SubjectsPage'
import { LessonPlanningPage } from './lessons/pages/LessonPlanningPage'
import { LessonSchedulePage } from './lessons/pages/LessonSchedulePage'
import { InboxPage } from './inbox/InboxPage'
import { HomePage } from './pages/home/HomePage'
import { LoginPage } from './pages/login/LoginPage'
import { PeoplePage } from './pages/people/PeoplePage'
import { EnrollmentListPage } from './pages/enrollments/EnrollmentListPage'
import { NewEnrollmentPage } from './pages/enrollments/NewEnrollmentPage'
import { SettingsPage } from './pages/settings/SettingsPage'
import { NotFoundPage } from './pages/system/NotFoundPage'
import { PlaceholderPage } from './pages/system/PlaceholderPage'
import { UsersPage } from './pages/users/UsersPage'
import { RequireAuth, RequireRole } from './session/RequireRole'
import { ALL_ROLES, MANAGER_ROLES } from './session/roles'
import { useCurrentUser, useSession } from './session/session-context'

/** Telas já construídas; o resto do menu (spec 05 §5.2) cai no PlaceholderPage. */
const BUILT = new Set([
  '/',
  '/usuarios',
  '/frequencia/justificar',
  '/frequencia/minha',
  '/aulas/cronograma',
  '/aulas/planejamento',
  '/estrutura-academica',
  '/pessoas',
  '/matriculas',
  '/solicitacoes',
])

/** Quem vê a Estrutura Acadêmica; só `COORDINATOR` vê os formulários (spec 05 §5.2). */
const ACADEMIC_READERS = ['TEACHER', 'ADMINISTRATIVE_STAFF', 'COORDINATOR'] as const

function LegacyAttendanceTrackingRedirect() {
  const user = useCurrentUser()
  return <Navigate to={user.role === 'STUDENT' ? '/frequencia/minha' : '/aulas/cronograma'} replace />
}

export default function App() {
  const { state, retry } = useSession()

  // Spec 05 §4: carregamento de tela cheia até o `/auth/me` responder, sem piscar o login.
  if (state.status === 'loading') return <FullScreenSpinner />
  if (state.status === 'error') {
    return (
      <div className="flex min-h-svh items-center justify-center p-20">
        <ErrorState message={state.error.message} correlationId={state.error.correlationId} onRetry={retry} />
      </div>
    )
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<HomePage />} />
        <Route
          path="pessoas"
          element={
            <RequireRole roles={MANAGER_ROLES}>
              <PeoplePage />
            </RequireRole>
          }
        />
        <Route
          path="usuarios"
          element={
            <RequireRole roles={MANAGER_ROLES}>
              <UsersPage />
            </RequireRole>
          }
        />
        <Route
          path="matriculas"
          element={
            <RequireRole roles={ALL_ROLES}>
              <EnrollmentListPage />
            </RequireRole>
          }
        />
        <Route
          path="matriculas/nova"
          element={
            <RequireRole roles={['ADMINISTRATIVE_STAFF', 'COORDINATOR']}>
              <NewEnrollmentPage />
            </RequireRole>
          }
        />
        <Route path="matriculas/trancar" element={<Navigate to="/matriculas" replace />} />
        <Route path="matriculas/solicitar-trancamento" element={<Navigate to="/matriculas" replace />} />
        <Route
          path="configuracoes"
          element={
            <RequireRole roles={ALL_ROLES}>
              <SettingsPage />
            </RequireRole>
          }
        />
        <Route
          path="aulas/cronograma"
          element={
            <RequireRole roles={ALL_ROLES}>
              <LessonSchedulePage />
            </RequireRole>
          }
        />
        <Route
          path="aulas/planejamento"
          element={
            <RequireRole roles={['TEACHER', 'COORDINATOR']}>
              <LessonPlanningPage />
            </RequireRole>
          }
        />
        {/* Execução e Materiais viraram ações da aula no Cronograma; Relatórios saiu por enquanto. */}
        <Route path="aulas/execucao" element={<Navigate to="/aulas/cronograma" replace />} />
        <Route path="aulas/materiais" element={<Navigate to="/aulas/cronograma" replace />} />
        <Route path="relatorios" element={<Navigate to="/" replace />} />
        <Route
          path="estrutura-academica"
          element={
            <RequireRole roles={ACADEMIC_READERS}>
              <AcademicStructurePage />
            </RequireRole>
          }
        />
        <Route
          path="estrutura-academica/cursos"
          element={
            <RequireRole roles={ACADEMIC_READERS}>
              <CoursesPage />
            </RequireRole>
          }
        />
        <Route
          path="estrutura-academica/disciplinas"
          element={
            <RequireRole roles={ACADEMIC_READERS}>
              <SubjectsPage />
            </RequireRole>
          }
        />
        <Route
          path="estrutura-academica/ofertas"
          element={
            <RequireRole roles={ACADEMIC_READERS}>
              <OfferingsPage />
            </RequireRole>
          }
        />
        <Route path="estrutura-academica/mapa" element={<Navigate to="/aulas/cronograma?modo=agenda" replace />} />
        <Route
          path="aulas/:lessonId/frequencia"
          element={
            <RequireRole roles={['TEACHER', 'COORDINATOR']}>
              <LessonAttendancePage />
            </RequireRole>
          }
        />
        <Route path="frequencia/chamada" element={<Navigate to="/aulas/cronograma" replace />} />
        <Route path="frequencia/acompanhamento" element={<LegacyAttendanceTrackingRedirect />} />
        <Route
          path="frequencia/minha"
          element={
            <RequireRole roles={['STUDENT']}>
              <AttendanceTrackingPage />
            </RequireRole>
          }
        />
        <Route
          path="frequencia/justificar"
          element={
            <RequireRole roles={['STUDENT']}>
              <AbsenceJustificationPage />
            </RequireRole>
          }
        />
        {ALL_MENU_ITEMS.filter((item) => !BUILT.has(item.path)).map((item) => (
          <Route
            key={item.path}
            path={`${item.path.slice(1)}${item.matchPrefix ? '/*' : ''}`}
            element={
              <RequireRole roles={item.roles}>
                <PlaceholderPage title={item.label} />
              </RequireRole>
            }
          />
        ))}
        <Route
          path="solicitacoes"
          element={
            <RequireRole roles={['ADMINISTRATIVE_STAFF', 'COORDINATOR']}>
              <InboxPage />
            </RequireRole>
          }
        />
        <Route path="frequencia/justificativas" element={<Navigate to="/solicitacoes?tipo=justificativa" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}