import {
  createBrowserRouter,
  createRoutesFromElements,
  Route,
} from "react-router"
import { RouterProvider } from "react-router/dom"

import { AUTHORIZE_PATH } from "@domain/consent"
import { AuthGate } from "@/components/shell/auth-gate"
import { CrashScreen } from "@/components/shell/crash-screen"
import { FormPageLayout } from "@/components/shell/form-page-layout"
import { TabLayout } from "@/components/shell/tab-layout"
import { useIsWideScreen } from "@/hooks/use-is-wide-screen"
import { AuthorizeScreen } from "@/routes/authorize"
import { GoalScreen } from "@/routes/goal"
import { GoalFormScreen } from "@/routes/goal/edit"
import { PastGoalScreen } from "@/routes/goal/past"
import { HistoryScreen } from "@/routes/history"
import { HomeScreen } from "@/routes/home"
import { MeasurementFieldsScreen } from "@/routes/settings/fields"
import { AiAgentsScreen } from "@/routes/settings/ai-agents"
import { DataScreen } from "@/routes/settings/data"
import { DeleteAccountScreen } from "@/routes/settings/delete-account"
import { PreferencesScreen } from "@/routes/settings/preferences"
import { RemindersScreen } from "@/routes/settings/reminders"
import { WaterSettingsScreen } from "@/routes/settings/water"
import { WaterContainersScreen } from "@/routes/settings/water-containers"
import { NotFoundScreen } from "@/routes/not-found"
import { PrivacyScreen } from "@/routes/privacy"
import { RegistrationScreen } from "@/routes/registration"
import { SettingsScreen } from "@/routes/settings"
import { TrendsScreen } from "@/routes/trends"

/** Wide screens read trends in Home, so the address opens it with weight expanded (ADR 0074). */
function TrendsRoute() {
  return useIsWideScreen() ? (
    <HomeScreen initialMetric="weightKg" />
  ) : (
    <TrendsScreen />
  )
}

// A data router, because `BrowserRouter` can't block a navigation.
const router = createBrowserRouter(
  createRoutesFromElements(
    <Route errorElement={<CrashScreen />}>
      <Route element={<AuthGate />}>
        <Route element={<TabLayout />}>
          <Route index element={<HomeScreen />} />
          <Route path="history" element={<HistoryScreen />} />
          <Route path="trends" element={<TrendsRoute />} />
          <Route path="settings" element={<SettingsScreen />} />
          <Route path="settings/water" element={<WaterSettingsScreen />} />
          <Route path="settings/reminders" element={<RemindersScreen />} />
          <Route path="settings/preferences" element={<PreferencesScreen />} />
          <Route path="settings/data" element={<DataScreen />} />
          <Route path="settings/ai-agents" element={<AiAgentsScreen />} />
          <Route path="settings/fields" element={<MeasurementFieldsScreen />} />
          <Route
            path="settings/delete-account"
            element={<DeleteAccountScreen />}
          />
          <Route
            path="settings/water/containers"
            element={<WaterContainersScreen />}
          />
          <Route path="goal" element={<GoalScreen />} />
          <Route path="goal/:id" element={<PastGoalScreen />} />
        </Route>
        <Route element={<FormPageLayout />}>
          <Route path="entry" element={<RegistrationScreen />} />
          {/* Keyed, so moving between the two forms starts over */}
          <Route path="goal/edit" element={<GoalFormScreen key="adjust" />} />
          <Route
            path="goal/new"
            element={<GoalFormScreen key="new" startsNew />}
          />
        </Route>
        <Route path={AUTHORIZE_PATH} element={<AuthorizeScreen />} />
      </Route>
      <Route path="privacy" element={<PrivacyScreen />} />
      <Route path="*" element={<NotFoundScreen />} />
    </Route>,
  ),
)

export function App() {
  return <RouterProvider router={router} />
}
