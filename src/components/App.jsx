import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate  } from 'react-router-dom';
import { LoginScreen } from './LoginScreen';
import PrimaryNavigation from './PrimaryNavigation';
import { PrimaryNavigationSlotProvider } from './PrimaryNavigationSlot';
import { CandidateAnketaGate, RequireAuth, ScreenLoading } from './RequireAuth';
import { onAuthStateChanged } from 'firebase/auth';
import { scheduleLatencyProbe } from './latencyProbeRemote';
import { installPushSignOutCleanup, refreshPushToken } from './pushNotificationsRemote';
import { startWriteOutbox, stopWriteOutbox } from 'utils/writeOutbox';
import toast from 'react-hot-toast';
import { auth, loadViewerProfile, refreshOwnProfileAfterMerge } from './config';
import { settlePrimaryAccount, shouldRecheckPrimaryAccount } from 'utils/accountLinks';
import { clearStoredAccessRights, isReadOnlyAdminUid, persistScreenAccess, resolveAccess, resolveSpecialHomeRoute } from 'utils/accessLevel';
import { applyStoredAppSettings } from 'hooks/useAppSettings';
import { clearMyProfileCache } from 'utils/myProfileCache';
import { clearFlowCache } from 'utils/flowOfflineWrites';
import { clearUtilitiesCache } from 'utils/utilitiesOfflineWrites';
import { clearPendingProfileEdits } from 'utils/myProfilePendingEdits';
import { clearCardFormPending } from 'utils/cardFormPendingEdits';
import { clearAdminCardPending } from 'utils/adminCardPendingSaves';
import { clearAdminOverlayPending } from 'utils/adminOverlayPendingDecisions';
import { clearReactionCache } from 'utils/matchingReactionCache';
import { clearPersistedFeedSnapshot } from 'utils/matchingFeedSnapshot';
import { clearContactsCache } from 'utils/matchingContactsCache';
import { clearCommentsCache } from 'utils/commentsStorage';
import { clearMatchingTimedStores } from 'utils/matchingTimedStore';
import { readRememberedViewerId } from 'utils/rememberedSession';
import { ReadOnlyBadge } from './ReadOnlyBadge';
import { ScreenErrorBoundary } from './ScreenErrorBoundary';

// Екрани вантажаться окремо від головного файлу. Доки вони стояли статичними
// імпортами, кожен відвідувач ще до форми входу качав 6,6 МБ JS (1,67 МБ gzip),
// зокрема PDF-, Excel- і Word-рушії адмінки, якими звичайний читач не
// користується ніколи: на повільному 4G середній телефон показував білий екран
// ~12 секунд. Форма входу лишається в головному файлі — вона перший екран
// новачка. Стрічку, «Мій профіль» і форму картки браузер довантажує у вільну
// хвилину (`webpackPrefetch`), тож після входу на них не чекають; адмінські
// екрани — лише тим, хто їх відкриває.
const pickNamed = (load, name) => () => load().then(module => ({ default: module[name] }));
const PrivacyPolicy = lazy(pickNamed(() => import('./PrivacyPolicy'), 'PrivacyPolicy'));
const SharedProfilePage = lazy(pickNamed(() => import('./SharedProfilePage'), 'SharedProfilePage'));
const AuthActionPage = lazy(pickNamed(() => import('./AuthActionPage'), 'AuthActionPage'));
const MyProfile = lazy(pickNamed(() => import(/* webpackPrefetch: true */ './MyProfile'), 'MyProfile'));
const Matching = lazy(() => import(/* webpackPrefetch: true */ './Matching'));
const ProfileCreationWorkspace = lazy(() => import(/* webpackPrefetch: true */ './ProfileCreationWorkspace'));
const AddNewProfile = lazy(pickNamed(() => import('./AddNewProfile'), 'AddNewProfile'));
const EditProfileRedirect = lazy(() => import('./EditProfileRedirect'));
const MedicationsPage = lazy(() => import('./MedicationsPage'));
const FlowManager = lazy(() => import('./FlowManager'));
const UtilitiesPage = lazy(() => import('./UtilitiesPage'));
const BudgetPage = lazy(() => import('./BudgetPage'));
const AdminNotificationsPage = lazy(() => import('./AdminNotificationsPage'));
const InvoiceBuilderPage = lazy(() => import('./InvoiceBuilderPage'));
const DocumentsPage = lazy(() => import('./DocumentsPage'));
const PartiesPage = lazy(() => import('./PartiesPage'));

// Тестовий акаунт бачить адмінські екрани, але база його правок там не приймає.
// На матчингу він пише як звичайний користувач (своя анкета, реакції, нотатки,
// чернетки, доповнення), а в конструкторі документів — як редактор
// `documentsBuilder`, тож там позначка брехала б: правка зберігається. Перелік —
// саме екранів, де запис проходить: новий екран, якого тут немає, отримує
// позначку, а не мовчанку. На `/matching/create-profile` позначку ставить сама
// форма й лише над чужою чернеткою (її автозбереження пише у вузол авторки, а
// туди правила пускають лише повного адміна): своя картка й доповнення там
// зберігаються.
// `/notifications` — свої налаштування сповіщень інспектор пише сам (правило
// `adminNotificationSettings/$uid`), тож «Лише читання» там було б неправдою.
// `/utilities` — комуналка лежить під власником (`multiData/utilities/{uid}`),
// і свою інспектор пише; чужу, обрану в переліку, екран сам показує лише на читання.
const READ_ONLY_INSPECTOR_WRITABLE_PATHS = ['/matching', '/matching/create-profile', '/my-profile', '/documents', '/parties', '/notifications', '/utilities'];

export const App = () => {

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isAdmin, setIsAdmin] = useState(null);
  const [canAccessAdd, setCanAccessAdd] = useState(false);
  const [canAccessInvoices, setCanAccessInvoices] = useState(false);
  // Flow відкривають не лише адмінам: адмін дає його окремому користувачеві
  // (`profileTechnical/{uid}/screenAccess`). Дані Flow лежать під власником
  // (`multiData/flow/{uid}`), тож кожен бачить і пише лише свої розрахунки.
  const [canAccessFlow, setCanAccessFlow] = useState(false);
  // Комуналка — так само (`screenAccess` = `utilities`), дані під власником
  // (`multiData/utilities/{uid}`).
  const [canAccessUtilities, setCanAccessUtilities] = useState(false);
  // Людина з виданими адміном екранами бачить лише їх: звичайні екрани
  // (стрічка, «Мій профіль») ведуть на перший виданий (`resolveSpecialHomeRoute`).
  // Перший кадр — із памʼяті пристрою, щоб ярлик не встигав показати анкету.
  const [specialHomeRoute, setSpecialHomeRoute] = useState(() => {
    try {
      const ownerId = localStorage.getItem('ownerId');
      if (!ownerId) return null;
      return resolveSpecialHomeRoute(resolveAccess({
        uid: ownerId,
      }));
    } catch {
      return null;
    }
  });
  const [isAccessResolved, setIsAccessResolved] = useState(false);
  // Стан входу окремо від рівня доступу: рівень читається з бази, тобто вже
  // після відповіді Firebase, а межа входу мусить спрацювати одразу — інакше
  // захищений екран устигне змонтуватись і почати читати базу без uid.
  const [authStatus, setAuthStatus] = useState('pending');
  // console.log('isLoggedIn :>> ', isLoggedIn);

  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    applyStoredAppSettings();
    const stored = localStorage.getItem('isLoggedIn');
    if (stored === 'true') {
      setIsLoggedIn(true);
    }
  }, []);

  useEffect(() => {
    if (!isLoggedIn || !isAccessResolved || isAdmin !== false) {
      return;
    }

    // Корінь `/` сюди більше не потрапляє: він сам веде не-адміна в «Мій
    // профіль» (див. маршрут нижче). Поки корінь чекав на цей ефект, людина
    // бачила там текст угоди, а історія тримала `/`, і «назад» повертав на нього.
    const isUnauthorizedAddRoute = location.pathname === '/add' && !canAccessAdd;

    // Екран, на який немає прав, не мовчить. Мовчазний редірект у «Мій
    // профіль» читався як поломка: людина відкривала адресу, а застосунок
    // без жодного слова показував їй її власну анкету — і відрізнити «прав
    // немає» від «щось зламалось» було ніяк. Лишився тут один такий екран —
    // адмінське `/add`; заводити картки може кожен, і `/matching/create-profile`
    // більше нікого не відсилає.
    if (isUnauthorizedAddRoute) {
      toast.error('Немає права на цей екран. Попросіть адміністратора відкрити доступ.', {
        id: 'route-access-denied',
      });
      navigate('/my-profile');
    }
  }, [isLoggedIn, isAccessResolved, navigate, isAdmin, location.pathname, canAccessAdd]);

  // Special page for admin
  useEffect(() => {
    // Вихід знімає токен push цього пристрою ще до виходу
    // (`pushNotificationsRemote`): після нього правила зняти не пустять.
    installPushSignOutCleanup();
    const unsubscribe = onAuthStateChanged(auth, async user => {
      setAuthStatus(user ? 'in' : 'out');
      if (user) {
        localStorage.setItem('ownerId', user.uid);
        // Дослати реакції й памʼятки, які база ще не підтвердила, — зокрема
        // ті, що лишились із вкладки, закритої без звʼязку (`utils/writeOutbox`).
        startWriteOutbox(user.uid);
        let userRole = '';
        let screenAccess = '';
        try {
          // Права й роль — з анкети в памʼяті пристрою, поки вона свіжа
          // (`loadViewerProfile`, шість годин); інакше з бази.
          const profile = await loadViewerProfile(user.uid);
          userRole = profile?.userRole || profile?.role || '';
          screenAccess = profile?.screenAccess || '';
        } catch (error) {
          console.error('Failed to load access profile for routes', error);
        }

        const access = resolveAccess({ uid: user.uid, userRole, screenAccess });
        setIsAdmin(access.isAdmin);
        setCanAccessAdd(access.canAccessAdd);
        setCanAccessInvoices(access.canAccessInvoices);
        setCanAccessFlow(access.canAccessFlow);
        setCanAccessUtilities(access.canAccessUtilities);
        setSpecialHomeRoute(resolveSpecialHomeRoute(access));
        localStorage.setItem('userRole', userRole);
        // Старі збірки клали на пристрій `accessLevel` і `canCreateProfiles`;
        // прав вони більше не означають (22.11), тож ключі знімаються.
        localStorage.removeItem('accessLevel');
        localStorage.removeItem('canCreateProfiles');
        persistScreenAccess(screenAccess);
        setIsAccessResolved(true);
        // Раз на добу з пристрою — скільки йде найменше читання бази
        // (`utils/latencyProbe`): цифри для рішення про регіон бази.
        scheduleLatencyProbe(user.uid);
        // Токен push раз на добу звіряється з пристроєм — лише там, де людина
        // вже дозволила сповіщення; діалогу дозволу тут не буває.
        refreshPushToken(user.uid);
        // Сесія, що вже була, раз на добу питає, чи акаунт досі головний
        // (`utils/accountLinks`): другий акаунт могли привʼязати з іншого
        // пристрою, і телефон, що сидів у другорядному, перемикається сам.
        // Форма входу робить це на кожному вході сама — тут її не дублюємо.
        // Після перемикання сторінка перезавантажується: змонтовані екрани
        // тримають дані другорядного.
        if (window.location.pathname !== '/login' && shouldRecheckPrimaryAccount(user.uid)) {
          void settlePrimaryAccount(auth, { onMerged: refreshOwnProfileAfterMerge }).then(outcome => {
            if (outcome === 'redirect') window.location.reload();
          });
        }
      } else {
        // Черга записів — теж памʼять пристрою про читача (текст памʼяток,
        // кого вподобано), тож стирається разом з рештою (`utils/writeOutbox`).
        stopWriteOutbox();
        localStorage.removeItem('ownerId');
        localStorage.removeItem('accessLevel');
        localStorage.removeItem('userRole');
        // Позначка входу — теж стан сесії. Поки вона лишалась від попереднього
        // читача, форма входу бачила «вже увійшли» й відсилала його на
        // захищений екран, а той — назад на форму: два редиректи по колу.
        localStorage.removeItem('isLoggedIn');
        // Власна анкета з «Мого профілю» (`utils/myProfileCache`) — теж стан
        // входу: на спільному пристрої наступний читач її мати не мусить.
        clearMyProfileCache();
        // Flow (особисті фінанси) з памʼяті пристрою — так само (`utils/flowOfflineWrites`).
        clearFlowCache();
        // Комуналка (`utils/utilitiesOfflineWrites`) — так само.
        clearUtilitiesCache();
        // Незбережені правки анкети — теж памʼять пристрою про читача.
        clearPendingProfileEdits();
        // І незбережене з форми «Додати картку» / доповнення.
        clearCardFormPending();
        // І недослані правки карток адміна (`utils/adminCardPendingSaves`): у них
        // стан картки разом з контактами.
        clearAdminCardPending();
        // І недослані рішення про пропозиції редакторів (`utils/adminOverlayPendingDecisions`).
        clearAdminOverlayPending();
        // Так само реакції й остання дека стрічки: вони теж памʼять пристрою
        // про конкретного читача (`utils/matchingCachePolicy`).
        clearReactionCache();
        clearPersistedFeedSnapshot();
        clearContactsCache();
        clearCommentsCache();
        clearMatchingTimedStores();
        clearStoredAccessRights();
        // Прочитаний рівень доступу — теж стан входу: без цього наступний
        // читач у тій самій вкладці дістав би обіцянку, видану попередньому.
        setIsAdmin(false);
        setCanAccessAdd(false);
        setCanAccessInvoices(false);
        setCanAccessFlow(false);
        setCanAccessUtilities(false);
        setSpecialHomeRoute(null);
        setIsAccessResolved(true);
      }
    });
    return () => unsubscribe();
  }, []);

  // Доки права не прочитані, адмінських маршрутів у таблиці ще немає — і
  // «такого маршруту немає» не можна плутати з «ще не знаємо». Інакше
  // адміністраторка, що відкрила посилання на `/edit/...`, поїхала б у «Мій
  // профіль» за мить до того, як її права приїхали з бази.
  const catchAllStatus = authStatus === 'in' && !isAccessResolved ? 'pending' : authStatus;
  const normalizedPathname = location.pathname.replace(/\/+$/, '') || '/';
  // Стрічка показує деку з кеша ще до відповіді Firebase (`allowRemembered`
  // на її маршруті), тож і навігація під нею — та сама, що після входу.
  const showsRememberedMatching = authStatus === 'pending'
    && normalizedPathname === '/matching'
    && Boolean(readRememberedViewerId());

  // Звичайний екран для людини з виданими екранами — перехід на її перший
  // виданий екран (див. `specialHomeRoute`).
  const regularScreen = element => (specialHomeRoute ? <Navigate to={specialHomeRoute} replace /> : element);

  return (
    <PrimaryNavigationSlotProvider>
      {(authStatus === 'in' || showsRememberedMatching) && ['/matching', '/matching/create-profile', '/my-profile', '/anketa'].includes(normalizedPathname) && <PrimaryNavigation />}
      {authStatus === 'in' && isReadOnlyAdminUid(auth.currentUser?.uid) && !READ_ONLY_INSPECTOR_WRITABLE_PATHS.includes(normalizedPathname) ? (
        <ReadOnlyBadge />
      ) : null}
      <ScreenErrorBoundary resetKey={normalizedPathname}>
      <Suspense fallback={<ScreenLoading />}>
      <Routes>
      {/* Публічні екрани не читають бази: це форма входу та текст угоди, на
          який веде кнопка «Умови» з самої форми. Решта застосунку — про
          конкретних людей, тож стоїть за межею входу. */}
      <Route path="/login" element={<LoginScreen setIsLoggedIn={setIsLoggedIn} authStatus={authStatus} />} />
      <Route path="/policy" element={<PrivacyPolicy />} />
      {/* Анкета за посиланням: без входу, але читає рівно один вузол —
          знімок `profileShares/{token}/card`, який власниця сама випустила
          й може відкликати (`utils/profileShare`). Межа входу решти
          застосунку від цього не зрушує: каталогу звідси не перелічити. */}
      <Route path="/p/:token" element={<SharedProfilePage />} />
      {/* Посилання з листів Firebase Auth (підтвердження пошти, зміна пароля):
          їх відкривають там, де людина ще не входила. Бази сторінка не
          читає — лише Firebase Auth з одноразовим кодом з адреси. */}
      <Route path="/auth/action" element={<AuthActionPage />} />

      {/* Корінь — робочий стіл адміна, решту він веде в «Мій профіль». Поки
          права не прочитані, тут очікування (`catchAllStatus`), а не текст
          угоди, який залогінена людина бачила тут до редиректу. */}
      <Route path="/" element={<RequireAuth status={catchAllStatus}>{isAdmin ? <AddNewProfile isLoggedIn={isLoggedIn} setIsLoggedIn={setIsLoggedIn} /> : <Navigate to={specialHomeRoute || '/my-profile'} replace />}</RequireAuth>} />
      <Route path="/my-profile" element={<RequireAuth status={authStatus}>{regularScreen(<MyProfile />)}</RequireAuth>} />
      {/* Посилання для кандидаток — донорок і СМ (`utils/candidateAnketa`):
          анкету заповнюють без входу, акаунт створюють у її кінці. */}
      <Route path="/anketa" element={<CandidateAnketaGate status={authStatus}><MyProfile candidate /></CandidateAnketaGate>} />
      <Route path="/my-profile-new" element={<Navigate to="/my-profile" replace />} />
      {canAccessAdd && <Route path="/add" element={<RequireAuth status={authStatus}><AddNewProfile isLoggedIn={isLoggedIn} setIsLoggedIn={setIsLoggedIn} /></RequireAuth>} />}
      {/* Стрічка — єдиний екран, який на 'pending' показують з кеша
          пристрою (`allowRemembered`): свої запити вона однаково запускає з
          `onAuthStateChanged`, а на 'out' межа веде на вхід. Форми правки
          й «Мій профіль» чекають на Firebase, як і раніше. */}
      <Route path="/matching" element={<RequireAuth status={authStatus} allowRemembered>{regularScreen(<Matching />)}</RequireAuth>} />
      {/* Заводити й доповнювати картки може кожен, хто увійшов: картка стає
          чернеткою. Службові читання цілих вузлів — лише адмінам. */}
      <Route path="/matching/create-profile" element={<RequireAuth status={authStatus}>{regularScreen(<ProfileCreationWorkspace />)}</RequireAuth>} />
      {isAdmin && <Route path="/edit/:userId" element={<RequireAuth status={authStatus}><EditProfileRedirect /></RequireAuth>} />}
      {isAdmin && <Route path="/medications/:userId" element={<RequireAuth status={authStatus}><MedicationsPage /></RequireAuth>} />}
      {canAccessFlow && <Route path="/flow" element={<RequireAuth status={authStatus}><FlowManager ownerId={auth.currentUser?.uid} /></RequireAuth>} />}
      {/* Комуналка: адмінам і тим, кому адмін її відкрив (`screenAccess`). */}
      {canAccessUtilities && <Route path="/utilities" element={<RequireAuth status={authStatus}><UtilitiesPage ownerId={auth.currentUser?.uid} /></RequireAuth>} />}
      {isAdmin && <Route path="/budget" element={<RequireAuth status={authStatus}><BudgetPage isAdmin={isAdmin} /></RequireAuth>} />}
      {/* Сповіщення адміна про дії користувачів (`functions/adminActivity.js`). */}
      {isAdmin && <Route path="/notifications" element={<RequireAuth status={authStatus}><AdminNotificationsPage /></RequireAuth>} />}
      {canAccessInvoices && <Route path="/invoices" element={<RequireAuth status={authStatus}><InvoiceBuilderPage isAdmin={canAccessInvoices} /></RequireAuth>} />}
      {canAccessInvoices && <Route path="/documents" element={<RequireAuth status={authStatus}><DocumentsPage isAdmin={canAccessInvoices} /></RequireAuth>} />}
      {canAccessInvoices && <Route path="/parties" element={<RequireAuth status={authStatus}><PartiesPage isAdmin={canAccessInvoices} /></RequireAuth>} />}

      {/* Маршрут, якого немає в цій таблиці, — це або чуже посилання, або
          екран, на який у читача немає прав. Обидва випадки закінчуються
          осмисленим екраном, а не білою сторінкою: незалогінений іде на вхід
          (і адреса їде з ним), залогінений — у «Мій профіль». */}
      <Route path="*" element={<RequireAuth status={catchAllStatus}><Navigate to={specialHomeRoute || '/my-profile'} replace /></RequireAuth>} />
      </Routes>
      </Suspense>
      </ScreenErrorBoundary>
    </PrimaryNavigationSlotProvider>
  );
};
