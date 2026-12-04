// The app shell: decides what to show from the signed-in state (auth/nextStep.js), then the routes.
//
// - Email links (/reset-password, /confirm-email) always open their screen, signed in or not.
// - Nobody signed in on this phone: Welcome, Sign in, Create account, Forgot password.
// - Signed in: first whatever step is due (own password, terms, invitations, no business, set PIN,
//   PIN lock), then the app with its bottom tabs. While the PIN is asked, /sign-in stays reachable for
//   "Forgot PIN" and after 5 wrong PINs.
// - Notices (session ended, register this phone, data removed, update the app) show under each tab
//   screen's header (components/AppNotices.jsx); nothing is deleted by them.

import { Suspense, lazy } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { useAuth } from './auth/AuthProvider.jsx';
import { STEP } from './auth/nextStep.js';
import BottomTabs from './components/BottomTabs.jsx';
import UpdatePrompt from './components/UpdatePrompt.jsx';
import Splash, { useSplash } from './components/Splash.jsx';
import SellScreen from './features/sell/SellScreen.jsx';
import ReviewSaleScreen from './features/sell/ReviewSaleScreen.jsx';
import SaleSavedScreen from './features/sell/SaleSavedScreen.jsx';
import SalesListScreen from './features/sell/SalesListScreen.jsx';
import SaleDetailsScreen from './features/sell/SaleDetailsScreen.jsx';
import CorrectionScreen from './features/corrections/CorrectionScreen.jsx';
import CorrectionSavedScreen from './features/corrections/CorrectionSavedScreen.jsx';
import { SellCartProvider } from './features/sell/SellCart.jsx';
import CustomersScreen from './features/customers/CustomersScreen.jsx';
import CustomerScreen from './features/customers/CustomerScreen.jsx';
import CustomerFormScreen from './features/customers/CustomerFormScreen.jsx';
import RepaymentScreen from './features/customers/RepaymentScreen.jsx';
import RepaymentSavedScreen from './features/customers/RepaymentSavedScreen.jsx';
import WhoOwesScreen from './features/customers/WhoOwesScreen.jsx';
import RemindTodayScreen from './features/customers/RemindTodayScreen.jsx';
import OwedBeforeScreen from './features/customers/OwedBeforeScreen.jsx';
import WriteOffScreen from './features/customers/WriteOffScreen.jsx';
import CustomerHistoryScreen from './features/customers/CustomerHistoryScreen.jsx';
import ProductListScreen from './features/products/ProductListScreen.jsx';
import ProductScreen from './features/products/ProductScreen.jsx';
import ProductFormScreen from './features/products/ProductFormScreen.jsx';
import CostNeededScreen from './features/products/CostNeededScreen.jsx';
import ProductHistoryScreen from './features/products/ProductHistoryScreen.jsx';
import StockInScreen from './features/stock/StockInScreen.jsx';
import TakeOutScreen from './features/stock/TakeOutScreen.jsx';
import CountScreen from './features/stock/CountScreen.jsx';
import SizeHistoryScreen from './features/stock/SizeHistoryScreen.jsx';
import LowStockScreen from './features/stock/LowStockScreen.jsx';
import CheckShelfScreen from './features/stock/CheckShelfScreen.jsx';
import TeamScreen from './features/team/TeamScreen.jsx';
import AddStaffScreen from './features/team/AddStaffScreen.jsx';
import PhonesScreen from './features/team/PhonesScreen.jsx';
import TodayScreen from './features/today/TodayScreen.jsx';
import TodayExpensesScreen from './features/today/TodayExpensesScreen.jsx';
import TodayListScreen from './features/today/TodayListScreen.jsx';
import CloseDayScreen from './features/today/CloseDayScreen.jsx';
import AddExpenseScreen from './features/expenses/AddExpenseScreen.jsx';
import ExpenseCategoriesScreen from './features/expenses/ExpenseCategoriesScreen.jsx';
import MoreScreen from './features/settings/MoreScreen.jsx';
import BusinessSettingsScreen from './features/settings/BusinessSettingsScreen.jsx';
import DownloadRecordsScreen from './features/records/DownloadRecordsScreen.jsx';
import HelpScreen from './features/help/HelpScreen.jsx';
import MyAccountScreen from './features/settings/MyAccountScreen.jsx';
import ChangeAccountScreen from './features/settings/ChangeAccountScreen.jsx';
import WelcomeScreen from './features/onboarding/WelcomeScreen.jsx';
import SignInScreen from './features/onboarding/SignInScreen.jsx';
import SignUpScreen from './features/onboarding/SignUpScreen.jsx';
import ForgotPasswordScreen from './features/onboarding/ForgotPasswordScreen.jsx';
import ResetPasswordScreen from './features/onboarding/ResetPasswordScreen.jsx';
import ConfirmEmailScreen from './features/onboarding/ConfirmEmailScreen.jsx';
import ChooseOwnPasswordScreen from './features/onboarding/ChooseOwnPasswordScreen.jsx';
import TermsScreen from './features/onboarding/TermsScreen.jsx';
import InvitationsScreen from './features/onboarding/InvitationsScreen.jsx';
import NoBusinessScreen from './features/onboarding/NoBusinessScreen.jsx';
import SetPinScreen from './features/onboarding/SetPinScreen.jsx';
import PinLockScreen from './features/onboarding/PinLockScreen.jsx';
import RegisterPhoneScreen from './features/onboarding/RegisterPhoneScreen.jsx';
import SyncStatusScreen from './features/needsAttention/SyncStatusScreen.jsx';

// The FE3/FE3.5 sync test screen: only in `npm run dev` and in a temporary test build
// (VITE_SYNC_TEST_SCREEN=1). In any other build `__SYNC_TEST_SCREEN__` is the constant `false`
// (vite.config.js), so this import and the screen's code are left out of the build entirely.
// `npm run check:no-test-screen` confirms it.
const DevSyncScreen = __SYNC_TEST_SCREEN__ ? lazy(() => import('./features/dev/DevSyncScreen.jsx')) : null;

// The frame around every tab screen: content centred at max 480px on wider screens, tabs at the bottom.
function Shell() {
  return (
    <div className="mx-auto min-h-dvh max-w-120 bg-ground">
      <Outlet />
      <UpdatePrompt place="aboveTabs" />
      <BottomTabs />
    </div>
  );
}

// The screen for a step that must happen before the app (null when the app itself can show).
const STEP_SCREENS = {
  [STEP.CHANGE_PASSWORD]: ChooseOwnPasswordScreen,
  [STEP.TERMS]: TermsScreen,
  [STEP.INVITATIONS]: InvitationsScreen,
  [STEP.NO_BUSINESS]: NoBusinessScreen,
  [STEP.SET_PIN]: SetPinScreen,
  [STEP.PIN]: PinLockScreen,
  [STEP.PIN_LOCKED_OUT]: PinLockScreen,
};

// The owner only, sending anyone else to `to` (write-offs, Epic 4 AC23).
function OwnerOnlyTo({ children, to }) {
  const { openBusiness } = useAuth();
  if (openBusiness?.role !== 'owner') return <Navigate to={to} replace />;
  return children;
}

// Screens only the owner uses (team and phones, Epic 0 AC7–AC11). Anyone else who opens one by its address
// goes back to More; the server refuses their team and phone requests anyway (403 FORBIDDEN).
function OwnerOnly({ children }) {
  const { openBusiness } = useAuth();
  if (openBusiness?.role !== 'owner') return <Navigate to="/more" replace />;
  return children;
}

// Screens only the owner and managers use (changing stock, stock lists and history: Epic 2 AC26). A sales
// associate who opens one by its address goes back to the Stock tab. The screens never rely on this alone:
// the server refuses an associate's stock changes too.
// `to`: where to send anyone else (the Stock tab by default).
function OwnerOrManager({ children, to = '/stock' }) {
  const { openBusiness } = useAuth();
  const role = openBusiness?.role;
  if (role !== 'owner' && role !== 'manager') return <Navigate to={to} replace />;
  return children;
}

export default function App() {
  const { loading, step } = useAuth();
  const { pathname } = useLocation();
  const showSplash = useSplash(!loading);

  // The opening splash, while the phone's database opens (and for at least a moment, see Splash.jsx).
  if (showSplash) return <Splash />;

  // Email links work in every state.
  if (pathname === '/reset-password') return <ResetPasswordScreen />;
  if (pathname === '/confirm-email') return <ConfirmEmailScreen />;

  if (step === STEP.SIGNED_OUT) {
    return (
      <>
        <Routes>
          <Route path="/welcome" element={<WelcomeScreen />} />
          <Route path="/sign-in" element={<SignInScreen />} />
          <Route path="/sign-up" element={<SignUpScreen />} />
          <Route path="/forgot-password" element={<ForgotPasswordScreen />} />
          <Route path="*" element={<Navigate to="/welcome" replace />} />
        </Routes>
        <UpdatePrompt />
      </>
    );
  }

  // While the PIN is asked, "Forgot PIN" and the locked-out state lead to a password sign-in.
  const pinStep = step === STEP.PIN || step === STEP.PIN_LOCKED_OUT;
  // The update prompt is on these screens too: a phone that opens on the PIN lock must still be offered
  // "A new version is ready" (it never reloads by itself; see UpdatePrompt).
  if (pinStep && (pathname === '/sign-in' || pathname === '/forgot-password')) {
    return (
      <>
        {pathname === '/sign-in' ? <SignInScreen /> : <ForgotPasswordScreen />}
        <UpdatePrompt />
      </>
    );
  }

  const StepScreen = STEP_SCREENS[step];
  if (StepScreen) {
    return (
      <>
        <StepScreen />
        <UpdatePrompt />
      </>
    );
  }

  return (
    // The sale being built is shared by Sell and Review (FE7), so it sits around every route.
    <SellCartProvider>
    <Routes>
      <Route path="/sign-in" element={<SignInScreen />} />
      <Route path="/forgot-password" element={<ForgotPasswordScreen />} />
      <Route path="/more/business" element={<BusinessSettingsScreen />} />
      <Route path="/more/account/password" element={<ChangeAccountScreen key="password" what="password" />} />
      <Route path="/more/account/phone" element={<ChangeAccountScreen key="phone" what="phone" />} />
      <Route path="/more/account/email" element={<ChangeAccountScreen key="email" what="email" />} />
      <Route path="/register-phone" element={<RegisterPhoneScreen />} />
      <Route path="/stock/new" element={<ProductFormScreen key="new" />} />
      <Route path="/stock/:productId/edit" element={<ProductFormScreen key="edit" />} />
      <Route path="/sell/review" element={<ReviewSaleScreen />} />
      <Route path="/sell/sales/:saleId/return" element={<CorrectionScreen kind="return" />} />
      <Route path="/sell/sales/:saleId/exchange" element={<CorrectionScreen kind="exchange" />} />
      <Route path="/today/expenses/new" element={<AddExpenseScreen />} />
      <Route path="/today/:date/close" element={<OwnerOrManager to="/today"><CloseDayScreen /></OwnerOrManager>} />
      <Route path="/customers/new" element={<CustomerFormScreen key="new" />} />
      <Route path="/customers/:customerId/edit" element={<OwnerOrManager to="/customers"><CustomerFormScreen key="edit" /></OwnerOrManager>} />
      <Route path="/customers/:customerId/repay" element={<RepaymentScreen />} />
      <Route path="/customers/notebook" element={<OwnerOrManager to="/customers"><OwedBeforeScreen key="notebook" /></OwnerOrManager>} />
      <Route path="/customers/:customerId/owed-before" element={<OwnerOrManager to="/customers"><OwedBeforeScreen key="one" /></OwnerOrManager>} />
      <Route path="/customers/:customerId/write-off" element={<OwnerOnlyTo to="/customers"><WriteOffScreen /></OwnerOnlyTo>} />
      <Route path="/more/team/add" element={<OwnerOnly><AddStaffScreen /></OwnerOnly>} />
      <Route path="/stock/:productId/in" element={<OwnerOrManager><StockInScreen /></OwnerOrManager>} />
      <Route path="/stock/:productId/out" element={<OwnerOrManager><TakeOutScreen /></OwnerOrManager>} />
      <Route path="/stock/:productId/count" element={<OwnerOrManager><CountScreen /></OwnerOrManager>} />
      {DevSyncScreen && (
        <Route
          path="/dev/sync"
          element={
            <Suspense fallback={null}>
              <DevSyncScreen />
            </Suspense>
          }
        />
      )}
      <Route element={<Shell />}>
        <Route path="/sell" element={<SellScreen />} />
        <Route path="/sell/saved/:saleId" element={<SaleSavedScreen />} />
        <Route path="/sell/sales" element={<SalesListScreen />} />
        <Route path="/sell/sales/:saleId" element={<SaleDetailsScreen />} />
        <Route path="/sell/corrections/:correctionId" element={<CorrectionSavedScreen />} />
        <Route path="/customers" element={<CustomersScreen />} />
        <Route path="/customers/owing" element={<OwnerOrManager to="/customers"><WhoOwesScreen /></OwnerOrManager>} />
        <Route path="/customers/remind" element={<OwnerOrManager to="/customers"><RemindTodayScreen /></OwnerOrManager>} />
        <Route path="/customers/:customerId" element={<CustomerScreen />} />
        <Route path="/customers/:customerId/history" element={<CustomerHistoryScreen />} />
        <Route path="/customers/:customerId/repayments/:repaymentId" element={<RepaymentSavedScreen />} />
        <Route path="/stock" element={<ProductListScreen />} />
        <Route path="/stock/cost-needed" element={<CostNeededScreen />} />
        <Route path="/stock/low" element={<OwnerOrManager><LowStockScreen /></OwnerOrManager>} />
        <Route path="/stock/check-shelf" element={<OwnerOrManager><CheckShelfScreen /></OwnerOrManager>} />
        <Route path="/stock/:productId/history/:sizeId" element={<OwnerOrManager><SizeHistoryScreen /></OwnerOrManager>} />
        <Route path="/stock/:productId" element={<ProductScreen />} />
        <Route path="/stock/:productId/history" element={<ProductHistoryScreen />} />
        <Route path="/today" element={<TodayScreen />} />
        <Route path="/today/expenses/categories" element={<OwnerOrManager to="/today"><ExpenseCategoriesScreen /></OwnerOrManager>} />
        <Route path="/today/:date/expenses" element={<TodayExpensesScreen />} />
        <Route path="/today/:date/people" element={<OwnerOrManager to="/today"><TodayListScreen kind="people" /></OwnerOrManager>} />
        <Route path="/today/:date/prices" element={<OwnerOrManager to="/today"><TodayListScreen kind="prices" /></OwnerOrManager>} />
        <Route path="/today/:date/stock" element={<OwnerOrManager to="/today"><TodayListScreen kind="stock" /></OwnerOrManager>} />
        <Route path="/today/:date/checks" element={<OwnerOrManager to="/today"><TodayListScreen kind="checks" /></OwnerOrManager>} />
        <Route path="/today/:date/closes" element={<OwnerOrManager to="/today"><TodayListScreen kind="closes" /></OwnerOrManager>} />
        <Route path="/more" element={<MoreScreen />} />
        <Route path="/more/account" element={<MyAccountScreen />} />
        <Route path="/more/team" element={<OwnerOnly><TeamScreen /></OwnerOnly>} />
        <Route path="/more/phones" element={<OwnerOnly><PhonesScreen /></OwnerOnly>} />
        <Route path="/more/sync" element={<SyncStatusScreen />} />
        <Route path="/more/records" element={<OwnerOnly><DownloadRecordsScreen /></OwnerOnly>} />
        <Route path="/more/help" element={<HelpScreen />} />
        <Route path="*" element={<Navigate to="/sell" replace />} />
      </Route>
    </Routes>
    </SellCartProvider>
  );
}
