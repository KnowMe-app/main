import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { FiChevronRight, FiPlus, FiTrash2, FiX } from 'react-icons/fi';
import { FaCheck, FaEye, FaEyeSlash, FaLock, FaTelegramPlane } from 'react-icons/fa';
import styled, { css, keyframes } from 'styled-components';
import { ScreenLoading } from './RequireAuth';
import {
  auth,
  fetchUserById,
  ensureOwnAvatarCacheControl,
  normalizeStoredDates,
  readOwnCardHidden,
  readOwnCardLikedAudience,
  rememberOwnLikedAudience,
  setOwnLikedAudienceEntries,
  syncUserSearchIdIndex,
  updateProfileRole,
  refreshOwnProfileAfterMerge,
  hasAccountRegistration,
} from './config';
import {
  LIKED_AUDIENCE,
  canOfferLikedAudiencePublication,
  isLikedAudienceProfile,
  isPrivateProfile,
  NOBODY_AUDIENCE,
  resolveLikedAudienceKind,
} from '../utils/likedAudience';
import { pickerFields, getFieldLabel, getFieldPlaceholder, getOptionLabel, getOptionValue } from './formFields';
import { listOfferedOptions } from '../utils/offeredOptions';
import { asExamplePlaceholder } from '../utils/examplePlaceholder';
import { makeUploadedInfo } from './makeUploadedInfo';
import { inputUpdateValue } from './inputUpdatedValue';
import { normalizeProfileFieldInput } from '../utils/profileNormalization';
import { PROFILE_ROLE_OPTIONS } from '../utils/profileRoleOptions';
import { stripSectionEmoji } from '../utils/sectionTitle';
import { listViewerRoles, resolveViewerCurrentRole } from '../utils/matchingPeerVisibility';
import { buildMatchingCardProjection, expandMatchingCard, parseHiddenRoles } from '../utils/matchingCardIndex';
import { formatDateToDisplay, mergePhoneVersions, normalizePhoneFieldValue, splitPhoneNumbers } from './inputValidations';
import LastDeliveryField from './LastDeliveryField';
import { readPastDateIssue } from '../utils/profileDate';
import { writeStoredFeedTab } from '../utils/programFeed';
import { readDeliveryDate } from '../utils/deliveryDateInput';
import {
  createUserWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  getAdditionalUserInfo,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { FcGoogle } from 'react-icons/fc';
import { buildGoogleProfileData, createGoogleAuthProvider, isGoogleSignInCancelled } from '../utils/googleAuth';
import {
  buildTelegramLoginLink,
  createTelegramLoginNonce,
  isTelegramLoginAvailable,
  saveTelegramLoginAttempt,
} from '../utils/telegramAuth';
import { requestPasswordResetEmail, requestVerificationEmail } from '../utils/emailVerification';
import Photos from './Photos';
import InfoModal, {
  ModalActionRow,
  ModalDangerButton,
  ModalGhostButton,
  ModalPrimaryButton,
  ModalText,
  ModalTitle,
} from './InfoModal';
import { uiText } from 'utils/uiTranslations';
import { isSearchIdIndexedField } from 'utils/searchKeyUtils';
import { useAppSettings } from 'hooks/useAppSettings';
import { canGrantProfilePrivileges, resolveAccess } from 'utils/accessLevel';
import { getCurrentDate } from './foramtDate';
import { authNotifications } from './authNotifications';
import TelegramLinkCard from './TelegramLinkCard';
import SignInMethodsCard from './SignInMethodsCard';
import {
  buildAuthLoginPayload,
  buildAuthProfilePayload,
  buildAuthSessionPayload,
  markAuthSession,
  MY_PROFILE_DRAFT_STORAGE_KEY,
  persistAccountProfile,
} from './authProfilePersistence';
import toast from 'react-hot-toast';
import { ProfileDotsMenu } from './ProfileDotsMenu';
import { usePrimaryNavigationHeaderTarget, usePrimaryNavigationSlot } from './PrimaryNavigationSlot';
import { KnowMeBrand } from './styles/knowme';
import { resolveMyProfileFieldText, resolveMyProfileSectionTitle } from '../utils/myProfileRoleTexts';
import { ProgramsEditor } from './programs/ProgramsEditor';
import { ParentProfileFields } from './programs/RoleProfileFields';
import { buildParentRoleSections, listPersonPublishFields, listRequiredSectionFields } from '../utils/myProfileSections';
import { useProgramDisplayCurrency, useProgramRates } from '../hooks/useProgramRates';
import {
  loadOwnPrograms,
  peekOwnPrograms,
  retryPendingPrograms,
  saveCardPrograms,
  useProgramsVersion,
} from '../utils/programsStore';
import { forgetProgramTerm, isSuggestedProgramTerm, loadProgramTerms, migrateLegacyProfilePrograms, readProgramsFromDb, rememberProgramTerms, writeProgramsToDb } from './programs/programsRemote';
import { isMarriedAnswer, isProgramsOwnerRoleHidden, listPrograms, listProgramBonuses, programsToRecord, resolveProgramsOwnerRole } from '../utils/donorPrograms';
import { MyProfileCardPreview } from './MyProfileCardPreview';
import { MyProfileShare } from './MyProfileShare';
import { getCurrentValue } from './getCurrentValue';
import { ACCOUNT_DELETION_EMAIL, requestOwnAccountDeletion } from '../utils/accountDeletion';
import AccountDeletionReason, { AccountDeletionAlternative, AccountDeletionWarning } from './AccountDeletionReason';
import { clearMyProfileCache, patchMyProfileCache, readMyProfileCache, writeMyProfileCache } from '../utils/myProfileCache';
import {
  capturePendingProfileGenerations,
  clearPendingProfileEdits,
  countPendingProfileEdits,
  readPendingProfileEdits,
  rememberPendingProfileEdit,
  settlePendingProfileEdits,
  subscribePendingProfileEdits,
} from '../utils/myProfilePendingEdits';
import { listShareableProfileRoles } from '../utils/profileShare';
import { CANDIDATE_ANKETA_ROLES, cleanCandidateDraft, markCandidateSignup, readCandidateRoleFromSearch, rememberCandidateDraftForExistingAccount } from '../utils/candidateAnketa';
import {
  DEFAULT_REWARD_CURRENCY,
  MY_PROFILE_HABIT_CHOICES,
  PROGRAM_PLACE_CHOICES,
  REWARD_CURRENCIES,
  REWARD_NEGOTIABLE,
  YES_WITH_DETAILS_FIELDS,
  composeRewardValue,
  encodeProgramPlaces,
  parseProgramPlaces,
  parseRewardValue,
  readYesDetails,
  readYesWithDetails,
} from '../utils/profileAnswers';

const Page = styled.main`
  /* Локальні псевдоніми з глобальних KnowMe-токенів: сторінка автоматично підтримує світлу/темну тему. */
  --accent: var(--km-accent);
  --accent-light: var(--km-accent-light);
  --accent-mid: var(--km-accent-mid);
  --bg: var(--km-bg);
  --card: var(--km-card);
  --text: var(--km-text);
  --muted: var(--km-muted);
  --border: var(--km-border);
  --radius: var(--km-radius);
  --shadow: var(--km-shadow);
  /* Бічний відступ сторінки — той самий, що в стрічці пошуку: на телефоні
     20 px з кожного боку забирали ширину в кожного блока анкети, і поруч зі
     стрічкою (10 px) «Мій профіль» виглядав вужчим екраном. */
  --page-gutter: 20px;
  @media (max-width: 600px) { --page-gutter: 10px; }
  /* Колонка анкети на широкому екрані. Без стелі поле «Зріст» на моніторі
     тягнулось на 1200 px, прев'ю картки стояло вузьким острівцем посередині,
     а панель публікації — від краю до краю: форма виглядала розсипаною по
     екрану. Бічний відступ блоків — більший із відступу сторінки й половини
     того, що лишається поза колонкою; відсотки тут рахуються від ширини
     сторінки, тож змінну читають лише прямі блоки сторінки й липкої смуги. */
  --page-max: 800px;
  --page-side: max(var(--page-gutter), calc((100% - var(--page-max)) / 2));
  font-family: var(--km-font);
  background: var(--bg);
  color: var(--text);
  min-height: 100vh;
`;

// Очікування анкети стоїть поверх невидимої сторінки (див. `profileLoading`).
const ProfileLoadingOverlay = styled.div`
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
`;

const Topbar = styled.div`
  background: var(--card);
  border-bottom: 1px solid var(--border);
  padding: 14px var(--page-side);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
`;
// Назву застосунку на ширшому за 600 px екрані вже несе спільна навігація
// (`PrimaryNavigation`), тож тут вона стояла другою, просто під першою. На
// телефоні навігація свою назву ховає — там ця лишається єдиною.
const TopbarBrand = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  @media (min-width: 601px) {
    display: none;
  }
`;
// На ширшому за 600 px екрані назву застосунку несе навігація, і рядок
// тримав сам лише статус праворуч — порожня смуга на всю ширину з однією
// пігулкою. Ліворуч тепер роль, як у рядку навігації телефона.
const TopbarRole = styled.div`
  display: none;
  @media (min-width: 601px) {
    display: block;
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 16px;
    font-weight: 600;
    color: var(--text);
  }
`;
const TopbarActions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
`;
// Шапка з назвою й меню «⋮» їде з рештою сторінки, а прогрес із вкладками
// розділів лишається вгорі (`StickyProgress`): це єдиний орієнтир у довгій
// анкеті — скільки заповнено і в якому розділі людина зараз. Коли прогрес
// поїхав разом зі шапкою, вкладки зникали на першому ж екрані прокрутки, і
// до іншого розділу лишалось гортати навмання.
// Роль і статус у рядку навігації телефона.
const NavProfileStatus = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
  padding: 0 6px;
`;
const NavProfileRole = styled.span`
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 16px;
  font-weight: 600;
  color: var(--text);
`;
const HeaderPanel = styled.div`
  background: var(--card);
`;
// Липкий блок стоїть сусідом `HeaderPanel`, а не всередині нього: `sticky`
// тримається лише в межах свого батька, і в шапці він відлипав би, щойно
// шапка сама виїхала за екран.
const StickyProgress = styled.div`
  position: sticky;
  top: calc(var(--km-top-nav-h, 0px) + env(safe-area-inset-top, 0px));
  z-index: 20;
  background: var(--card);
  border-bottom: 1px solid var(--border);

  /* Поки відкрита програма, смуга «Заповнено N з M» нічого не каже про
     програму, а на телефоні разом із вкладками забирала понад сотню пікселів
     над полями. Лишаються самі вкладки, тонше. */
  ${({ $compact }) => ($compact ? `
    > div:first-child { display: none; }
    > nav { padding-block: 8px; }
  ` : '')}
`;
const CONTENT_SECTION_TOP_GAP = 18;
// Наскільки вище за верх розділу зупиняється scrollToSection() і де scroll-spy
// вважає розділ активним. До цього відступу додається висота липкого блоку
// прогресу (`getStickyOffset`): інакше розділ ставав би під нього.
const SECTION_SCROLL_GAP = CONTENT_SECTION_TOP_GAP;
const SCROLL_ACTIVE_SECTION_GAP = 16;
const PROGRAMMATIC_SCROLL_FALLBACK_MS = 1800;
const CONFIRMATION_TITLE_ID = 'my-profile-confirmation-title';
const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const scrollBehavior = () => prefersReducedMotion() ? 'auto' : 'smooth';
const sectionAnchorId = key => `my-profile-section-${key}`;
const fieldControlId = name => `my-profile-field-${name}`;
const fieldLabelId = name => `${fieldControlId(name)}-label`;
const fieldHintId = name => `${fieldControlId(name)}-hint`;
const ProgressWrap = styled.div`
  display: grid;
  gap: 4px;
  padding: 9px var(--page-side) 0;
  font-size: 13px;
  line-height: 1.3;
  color: var(--muted);
`;
const ProgressLabel = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 8px;
  align-items: baseline;

  b { color: var(--km-accent-text); font-weight: 600; }
`;
const ProgressTrack = styled.div`
  height: 4px;
  border-radius: 99px;
  overflow: hidden;
  background: var(--border);

  > div { height: 100%; border-radius: inherit; background: var(--accent); }
`;
const NextFieldsRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  /* Стоїть одразу під «бракує полів» у «Публікації»: без відступу згори
     два переліки чіпів зливались в один. */
  margin: 16px 0 14px;
  font-size: 13px;
  color: var(--muted);
`;
const NextFieldChip = styled.button`
  border: none;
  border-radius: 99px;
  padding: 4px 10px;
  background: var(--km-fill, var(--border));
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
`;
/* Вкладки розділів — текст із рискою під активною, а заповнений розділ
 * позначає зелена галочка. Тут стояли пігулки з емодзі, де помаранчева
 * заливка («тут ви зараз») і зелена рамка («заповнено») накладались на
 * одну кнопку, і без підказки не було видно, що з двох означає колір; а
 * емодзі (📷 🏢 💶) єдині на екрані розмовляли іншою мовою, ніж лінійні
 * значки навігації. */
const SectionNavigation = styled.nav`
  position: relative;
  margin-inline: var(--page-side);
  &::before, &::after {
    content: '';
    position: absolute;
    inset-block: 4px 0;
    width: 24px;
    z-index: 1;
    pointer-events: none;
  }
  &[data-overflow-start]::before {
    inset-inline-start: 0;
    background: linear-gradient(to right, var(--card), transparent);
  }
  &[data-overflow-end]::after {
    inset-inline-end: 0;
    background: linear-gradient(to left, var(--card), transparent);
  }
`;
const Tabs = styled.div`
  display: flex;
  gap: 20px;
  padding-top: 4px;
  overflow: auto;
  scrollbar-width: none;
  &::-webkit-scrollbar { display: none; }
`;
const Tab = styled.button`
  flex-shrink: 0; display: inline-flex; align-items: center; gap: 5px;
  min-height: 44px; padding: 0; border: 0; background: transparent;
  font-size: 14px; font-weight: ${({ $active }) => ($active ? 600 : 500)};
  color: ${({ $active }) => ($active ? 'var(--text)' : 'var(--muted)')};
  box-shadow: inset 0 -2px 0 ${({ $active }) => ($active ? 'var(--accent)' : 'transparent')};
  cursor: pointer;
  &:focus-visible { outline: 2px solid var(--km-accent-text); outline-offset: -2px; border-radius: 4px; }
  svg { color: var(--km-success); flex: 0 0 auto; }
`;
const Card = styled.div`
  margin: 0 var(--page-side) 16px;
  background: var(--card);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  /* clip, а не hidden: обрізає кути так само, але не стає контейнером
     прокрутки — інакше липкий перегляд програми всередині не прилипав. */
  overflow: hidden;
  overflow: clip;
  scroll-margin-top: ${CONTENT_SECTION_TOP_GAP}px;
`;
const FirstContentCard = styled(Card)`margin-top: ${CONTENT_SECTION_TOP_GAP}px;`;
const Header = styled.div`display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid var(--border);background:var(--bg);`;
const SectionHeading = styled.h2`margin:0;font-size:14px;font-weight:600;`;
const FieldGroup = styled.div`padding:0 18px;`;
const fieldHighlight = keyframes`
  0% { opacity: 0; }
  8%, 70% { opacity: 1; }
  100% { opacity: 0; }
`;
// Поле, до якого привели «Варто дописати» чи перелік того, чого бракує, на
// мить підсвічується (`data-highlight`, ставить `scrollToField`): прокрутка
// зупиняла поле десь посеред екрана серед інших таких самих, і людина не
// бачила, яке з них просили заповнити. Тло — окремий шар (`::before`) на всю
// ширину картки, від краю до краю, зі смужкою акценту на краю картки: поки тло
// добудовувалось тінями, а смужка стояла `inset` на самому полі, вона
// впиралась у текст підпису, а тло з обох боків від неї читалось латкою.
// Шар позиціонується, а не росте відступом, — інакше поле зсувалось би під
// пальцем; `position`/`isolation` — лише на час підсвітки: постійний контекст
// накладання в кожного поля ховав би під сусіднім полем спливні елементи.
const Field = styled.div`
  padding:14px 0;
  border-bottom:1px solid var(--border);
  &:last-child{border-bottom:none;}
  &[data-highlight] { position: relative; isolation: isolate; }
  &[data-highlight]::before {
    content: '';
    position: absolute;
    /* -1px згори й знизу накриває риски між полями, -18px — відступ розділу. */
    inset: -1px -18px;
    z-index: -1;
    background: var(--km-accent-light);
    box-shadow: inset 3px 0 0 var(--km-accent);
    opacity: 0;
    animation: ${fieldHighlight} 2.4s ease-out;
    pointer-events: none;
  }
  /* Підпис поля — перший нащадок (Label), він теж бере акцент. */
  &[data-highlight] > :first-child { color: var(--km-accent-text); }
  @media (prefers-reduced-motion: reduce) {
    &[data-highlight]::before { opacity: 1; animation: none; }
  }
`;
// Підпис поля — звичайним реченням: 11 px великими з розрядкою читались
// гірше за саме значення й кричали з кожного рядка форми.
const Label = styled.div`display:block;font-size:13px;font-weight:500;color:var(--muted);margin-bottom:6px;`;
// Навіщо поле — дрібним рядком під підписом (зараз лише в дня місячних).
const FieldHint = styled.div`font-size:12px;line-height:1.4;color:var(--muted);margin:-2px 0 8px;`;
const Input = styled.input`
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  /* Заливка без рамки, як рядок пошуку; рамка — на фокусі. */
  background: var(--km-fill);
  border: 1.5px solid transparent;
  border-radius: 10px;
  padding: 10px 38px 10px 14px;
  outline: none;
  &:focus { background: var(--card); border-color: var(--accent); box-shadow: 0 0 0 3px var(--km-accent-ring); }
  ${({ $missing }) => $missing && `
    border-color: #D44;
    box-shadow: 0 0 0 3px rgba(221, 68, 68, .1);
  `}
`;
const TextArea = styled.textarea`
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  background: var(--km-fill);
  border: 1.5px solid transparent;
  border-radius: 10px;
  padding: 10px 38px 10px 14px;
  outline: none;
  min-height: 90px;
  &:focus { background: var(--card); border-color: var(--accent); box-shadow: 0 0 0 3px var(--km-accent-ring); }
  ${({ $missing }) => $missing && `
    border-color: #D44;
    box-shadow: 0 0 0 3px rgba(221, 68, 68, .1);
  `}
`;
const FieldControl = styled.div`
  position: relative;
  width: 100%;
  min-width: 0;
`;
const ClearFieldButton = styled.button`
  position: absolute;
  top: 50%;
  right: 8px;
  transform: translateY(-50%);
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
`;
const ChipRow = styled.div`display:flex;flex-wrap:wrap;gap:6px;`;
const Chip = styled.button`
  /* Вибране — заливкою, як чіп ролі в «Хто ви»: блідо-помаранчеве з
     помаранчевим текстом від невибраного з першого погляду не відрізнялось.
     Невибране — заливкою без рамки, як решта вторинних контролів (поля тієї
     ж форми, чіпи стрічки, чіпи «Поділитися анкетою»): білі пігулки з сірим
     контуром були єдиним місцем на екрані з контурами, і стіна з семидесяти
     таких у «Зовнішності» читалась сіткою рамок, а не відповідями. */
  display: inline-flex; align-items: center; gap: 6px;
  min-height: 36px; padding: 0 13px; border-radius: 99px; font-size: 14px; border: 1px solid ${({ selected }) => (selected ? 'var(--accent)' : 'transparent')};
  background: ${({ selected }) => (selected ? 'var(--km-action)' : 'var(--km-fill)')}; color: ${({ selected }) => (selected ? 'var(--km-on-accent, #fff)' : 'var(--text)')};
  cursor: pointer;
  &:focus-visible { outline: none; box-shadow: 0 0 0 3px var(--km-accent-ring); }
  svg { flex: 0 0 auto; }
  ${({ $missing }) => $missing && `
    border-color: #D44;
    box-shadow: 0 0 0 3px rgba(221, 68, 68, .1);
  `}
`;
const SubmitWrap = styled.div`
  margin: 8px var(--page-side) 24px;
  padding: 18px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
`;
/*
 * Блок «Публікація».
 *
 * Одна анкета — це опис і одна кнопка на всю ширину, без назви ролі й без
 * статусу: що саме публікується, видно з самої форми над блоком, а стан
 * каже опис і слово на кнопці («Опублікувати» / «Приховати»).
 *
 * Кілька анкет — по рядку на кожну: ліворуч «Анкета донора», праворуч спаяна
 * пара кнопок, як серце з хрестиком у ряду рішень (`RowReactionPair`):
 * головна дія й кошик «Очистити» в одній рамці з рискою між ними. Окремим
 * червоним словом поруч «Очистити» читалось як друга головна дія, а окремим
 * значком — губилось.
 */
const PublishHead = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;

  > h2 { font-size: 18px; font-weight: 700; color: var(--text); }
  > span { font-size: 13px; line-height: 1.45; color: var(--muted); }
`;
const PublishSingleAction = styled.div`margin-top:16px;`;
// Три відповіді на «Ви — агенція?» не вміщаються рядком на телефоні.
const RoleChangeActions = styled.div`
  display: grid;
  gap: 8px;
  margin-top: 16px;

  > button { width: 100%; margin: 0; }
`;
/*
 * Чого бракує до публікації — названо поіменно, і кожне веде до свого поля.
 * Тост показувався й зникав, а кнопка «Опублікувати» стоїть унизу сторінки,
 * тож людина гортала вгору й шукала поле наосліп.
 */
const PublishMissing = styled.div`
  margin-top: 14px;
  display: grid;
  gap: 8px;

  > span { font-size: 13px; color: var(--muted); }
`;
const PublishMissingList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;
const PublishMissingChip = styled.button`
  border: none;
  border-radius: 999px;
  min-height: 36px;
  padding: 7px 12px;
  background: var(--km-fill);
  color: var(--km-accent-text, var(--km-accent));
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
`;
/*
 * Липка дія внизу, поки анкету не опубліковано. Блок «Публікація» стоїть
 * під усією анкетою — на телефоні це дев'ятий екран, — і до головної дії
 * сторінки треба було догортати. Панель стоїть над нижньою навігацією
 * (`--km-bottom-nav-h`) і веде або одразу до публікації, або до переліку
 * того, чого бракує.
 * `env(safe-area-inset-bottom)` тут немає з тієї ж причини, що й у нижній
 * навігації: Firefox на Android кладе туди висоту власного тулбара, і під
 * нижньою дією стояла порожня смуга завбільшки з саму панель.
 */
const PublishDock = styled.div`
  /* Плаває над нижньою навігацією тією самою пігулкою: суцільна смуга на
     всю ширину разом із панеллю вкладок забирала чверть екрана. */
  position: fixed;
  /* На широкому екрані — під колонкою анкети, а не від краю до краю: напис
     ліворуч і кнопка праворуч розходились на весь монітор. */
  left: max(12px, calc((100% - var(--page-max, 800px)) / 2));
  right: max(12px, calc((100% - var(--page-max, 800px)) / 2));
  bottom: var(--km-bottom-nav-h, 0px);
  /* Над смугою згасання під навігацією (z-index 899), інакше її низ тонув би. */
  z-index: 901;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 6px 6px 16px;
  border-radius: 28px;
  background: var(--card);
  border: 1px solid var(--border);
  box-shadow: 0 8px 24px rgba(0, 0, 0, .12);

  > span { flex: 1; min-width: 0; font-size: 13px; color: var(--muted); }

  /* Поки людина набирає, панель над клавіатурою лише закривала б поле
     (\`km-keyboard-open\` ставить \`PrimaryNavigation\`). */
  :root.km-keyboard-open & { display: none; }
`;
const PublishDockButton = styled.button`
  flex: 0 1 auto;
  max-width: 62%;
  min-height: 44px;
  border: none;
  border-radius: 22px;
  padding: 8px 14px;
  background: ${({ $muted }) => ($muted ? 'var(--km-fill)' : 'var(--km-action)')};
  color: ${({ $muted }) => ($muted ? 'var(--text)' : 'var(--km-on-accent, #fff)')};
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.2;
  overflow-wrap: anywhere;
  cursor: pointer;
`;
/*
 * «Очистити анкету» — окремим рядком у самому кінці «Публікації», а не
 * кошиком поруч із «Опублікувати»: незворотна дія стояла впритул до головної,
 * і в анкети з кількома ролями кошик сидів у кожній парі кнопок, хоч до
 * публікації не мав стосунку (на прохання власниці продукту). При кількох
 * анкетах — по кнопці на кожну («Очистити дані: Донор ооцитів»). Незворотність
 * тримає модалка (`DelConfirm`), а саме очищення — `clearProfileFields` /
 * `clearRoleFields`: порожні рядки лягають новими версіями полів, тож адмін
 * бачить історію.
 */
const ClearAnketaList = styled.div`
  display:flex;
  flex-direction:column;
  align-items:flex-start;
  gap:2px;
  margin-top:18px;
  padding-top:10px;
  border-top:1px solid var(--border);
`;
const ClearAnketaBtn = styled.button`
  display:inline-flex;
  align-items:center;
  gap:8px;
  min-height:40px;
  padding:0 4px;
  border:0;
  background:transparent;
  color:var(--muted);
  font:inherit;
  font-size:14px;
  font-weight:500;
  cursor:pointer;

  &:hover, &:focus-visible { color:var(--km-danger, #D44); }
`;
const RoleActionList = styled.div`
  display:flex;
  flex-direction:column;
  margin-top:10px;
`;
const RoleActionRow = styled.div`
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:12px;
  padding:12px 0;

  & + & { border-top:1px solid var(--border); }
  &:last-child { padding-bottom:0; }
`;
const RoleActionMeta = styled.div`
  display:flex;
  flex-direction:column;
  gap:3px;
  min-width:0;

  b { font-size:15px; font-weight:600; color:var(--text); line-height:1.3; }
`;
// Під назвою — лише «у стрічці», коли анкету видно: неопублікована анкета
// окремого напису не потребує, про неї вже каже кнопка «Опублікувати».
const RolePublishStatus = styled.span`
  display:inline-flex;
  align-items:center;
  gap:6px;
  font-size:12px;
  font-weight:600;
  color:var(--km-success-text);

  &::before { content:''; width:7px; height:7px; border-radius:50%; background:currentColor; }
`;
// Дія анкети в її рядку. Опублікувати — заповнена помаранчевим, приховати —
// рамкою: та сама градація, що й між головною й другорядною кнопками на решті
// екрана. Кошика тут більше немає — він у кінці блоку (`ClearAnketaList`).
const RoleActionPair = styled.div`
  display:flex;
  flex:none;
  align-items:stretch;
  max-width:58%;
  min-height:40px;
  border-radius:12px;
  overflow:hidden;
  ${({ $primary }) => ($primary
    ? 'background:var(--km-action);'
    : 'background:var(--card);border:1.5px solid var(--border);')}

  > button {
    display:inline-flex;
    align-items:center;
    justify-content:center;
    border:0;
    background:transparent;
    color:${({ $primary }) => ($primary ? 'var(--km-on-accent, #fff)' : 'var(--text)')};
    font-size:14px;
    font-weight:${({ $primary }) => ($primary ? 700 : 600)};
    overflow-wrap:anywhere;
    cursor:pointer;
  }

  > button + button {
    border-left:1px solid ${({ $primary }) => ($primary ? 'rgba(255,255,255,0.4)' : 'var(--border)')};
  }
`;
const RolePairMainBtn = styled.button`min-width:0;padding:6px 16px;`;
// Зняти з публікації — дія того самого розміру, але не головна: помаранчевий
// градієнт лишається за «Опублікувати», а не за протилежним.
const UnpublishBtn = styled.button`
  width:100%;
  padding:15px;
  background:var(--card);
  color:var(--text);
  border:1.5px solid var(--border);
  border-radius:var(--radius);
  font-size:15px;
  font-weight:600;
  cursor:pointer;
`;
/*
 * Публікація «лише для вподобаних» (`utils/likedAudience`).
 *
 * Друга, тихіша кнопка під головною: режим — свідомий обмін анонімності на
 * кількість пропозицій, і людина мусить прочитати, на що міняє, ще до того,
 * як натисне. Тому застереження стоїть поруч із кнопкою завжди, а не тостом
 * після: тост читають уже після рішення.
 */
const LikedAudienceBtn = styled(UnpublishBtn)`
  margin-top:10px;
  display:flex;
  align-items:center;
  justify-content:center;
  gap:8px;

`;
/*
 * Хто бачитиме анкету — три способи, від найширшого до найанонімнішого:
 * усі в стрічці, лише вподобані, лише за посиланням. Кожен — окрема плашка з
 * назвою, тим, що він означає, і своєю кнопкою; поточний — рамкою акценту й
 * позначкою «Зараз так». Доти «лише вподобаним» було другою кнопкою під
 * «Опублікувати» з помаранчевою приміткою, а посилання — окремою карткою
 * «Поділитися анкетою» під «Публікацією», і що це три відповіді на одне
 * питання, людина мусила здогадатись сама.
 */
const WaysTitle = styled.div`
  margin:18px 0 0;
  font-size:15px;
  font-weight:700;
  color:var(--text);
`;
const WayCard = styled.div`
  ${({ $plain, $current }) => ($plain ? 'margin-top:16px;' : `
    margin-top:10px;
    padding:14px;
    border-radius:14px;
    border:1.5px solid ${$current ? 'var(--accent)' : 'var(--border)'};
    background:var(--card);
  `)}
  scroll-margin-top:${CONTENT_SECTION_TOP_GAP}px;

  ${PublishSingleAction} { margin-top:12px; }
  > ${LikedAudienceBtn} { margin-top:12px; }
`;
const WayHead = styled.div`
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  gap:6px 8px;

  > b { font-size:15px; font-weight:700; color:var(--text); }
`;
const WayTag = styled.span`
  padding:2px 9px;
  border-radius:99px;
  font-size:12px;
  font-weight:600;
  background:${({ $current }) => ($current ? 'var(--km-action)' : 'var(--km-fill)')};
  color:${({ $current }) => ($current ? 'var(--km-on-accent, #fff)' : 'var(--muted)')};
`;
const WayText = styled.p`
  margin:6px 0 0;
  font-size:13px;
  line-height:1.5;
  color:${({ $muted }) => ($muted ? 'var(--muted)' : 'var(--text)')};
`;

/*
 * Слова режиму «лише для вподобаних» — свої для кожного боку ринку
 * (`resolveLikedAudienceKind`). Донорка й СМ відкриваються агенціям,
 * клінікам і батькам і втрачають пропозиції програм; агенція, клініка й
 * батьки відкриваються донорам, СМ і одне одному, ховають разом з анкетою
 * програми й втрачають звернення. Один текст на обидва боки або обіцяв би
 * агенції «програми, які вам запропонують», або мовчав би про її програми.
 */
const LIKED_AUDIENCE_TEXTS = Object.freeze({
  person: Object.freeze({
    publishButton: 'Опублікувати лише для тих, кого я вподобала',
    restrictButton: 'Показувати лише тим, кого я вподобала',
    offer: 'Анкету побачать лише агенції, клініки й біологічні батьки, яких ви вподобали — зокрема ті, кого ви вже вподобали раніше, — і лише доки вподобання стоїть. Для всіх інших її не буде ні в стрічці, ні в пошуку.',
    caveat: 'Так більше анонімності, але менше пропозицій: анкету побачить менше агенцій, тож і програм вам, найімовірніше, запропонують менше.',
    nobodyYet: 'Ви ще нікого не вподобали, тож зараз анкету не бачить ніхто. Вподобайте агенцію, клініку чи біологічних батьків у стрічці — і вони одразу її побачать.',
    howTo: 'Вподобайте агенцію, клініку чи біологічних батьків у стрічці — і вони одразу побачать анкету. Знімете вподобання — і для них вона закриється.',
    chipNobody: 'Ви ще нікого не вподобали — зараз анкету не бачить ніхто. Вподобайте агенцію, клініку чи батьків у стрічці',
    chipCount: 'Ті, кого ви вподобали: {count}. Решта агенцій, клінік і батьків її не бачать',
    chipGeneric: 'Ті, кого ви вподобали. Решта агенцій, клінік і батьків її не бачать',
    modalAfterOk: 'Після «OK» анкета одразу зникне зі стрічки й пошуку для всіх. Її бачитимуть лише агенції, клініки й біологічні батьки, яких ви вподобали — зокрема раніше, — і лише доки вподобання стоїть.',
    modalNewcomers: 'Нові агенції, клініки й біологічні батьки зʼявляються в застосунку постійно.',
    modalNewcomersResult: 'Вашої анкети вони не побачать і нічого не зможуть вам запропонувати, доки ви самі їх не вподобаєте.',
    modalTradeoff: 'Більше анонімності — менше пропозицій. Повернути звичайну публікацію можна будь-коли кнопкою «Опублікувати для всіх».',
  }),
  organisation: Object.freeze({
    publishButton: 'Опублікувати лише для вподобаних',
    restrictButton: 'Показувати лише вподобаним',
    offer: 'Анкету й програми побачать лише ті, кого ви вподобали — донори ооцитів, сурогатні мами, біологічні батьки чи агенції, зокрема вподобані раніше, — і лише доки вподобання стоїть. Для всіх інших їх не буде ні в стрічці, ні в пошуку.',
    caveat: 'Так більше закритості, але менше звернень: анкету й програми побачить менше людей, тож і відгукнеться на них, найімовірніше, менше кандидаток.',
    nobodyYet: 'Ви ще нікого не вподобали, тож зараз анкету й програми не бачить ніхто. Вподобайте донора, сурогатну маму чи батьків у стрічці — і вони одразу їх побачать.',
    howTo: 'Вподобайте донора, сурогатну маму чи батьків у стрічці — і вони одразу побачать анкету й програми. Знімете вподобання — і для них вони закриються.',
    chipNobody: 'Ви ще нікого не вподобали — зараз анкету й програми не бачить ніхто. Вподобайте когось у стрічці',
    chipCount: 'Ті, кого ви вподобали: {count}. Решта не бачить ні анкети, ні програм',
    chipGeneric: 'Ті, кого ви вподобали. Решта не бачить ні анкети, ні програм',
    modalAfterOk: 'Після «OK» анкета й програми одразу зникнуть зі стрічки й пошуку для всіх. Їх бачитимуть лише ті, кого ви вподобали — зокрема раніше, — і лише доки вподобання стоїть.',
    modalNewcomers: 'Нові донори, сурогатні мами й біологічні батьки зʼявляються в застосунку постійно.',
    modalNewcomersResult: 'Вашої анкети й програм вони не побачать і не зможуть вам написати, доки ви самі їх не вподобаєте.',
    modalTradeoff: 'Більше закритості — менше звернень. Повернути звичайну публікацію можна будь-коли кнопкою «Опублікувати для всіх».',
  }),
});

// Роль — перше рішення в анкеті: від неї залежить, які поля взагалі показувати.
// Тому вона стоїть над формою окремим рядом, а не полем усередині секції.
// Але рішення це вже ухвалене на реєстрації, і змінюють його рідко, тож
// згорнуте воно — один рядок «Хто ви · Донор ооцитів · Змінити»
// (`rolePickerOpen`). Розгорнутий блок з пʼятьма чіпами й поясненням займав
// ~200 px угорі: на телефоні 360×640 перший екран «Мого профілю» був шапкою,
// вибором ролі й половиною прев'ю — без жодного фото й жодного поля анкети.
const RoleCard = styled.div`
  margin: ${CONTENT_SECTION_TOP_GAP}px var(--page-side) 16px;
  padding: ${({ $open }) => ($open ? '16px 18px' : '6px 8px 6px 18px')};
  background: var(--card);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
`;
const RoleSummary = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  ${({ $open }) => ($open ? 'margin-bottom: 12px;' : '')}

  > b {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }
`;
// Підпис звичайним реченням 13 px, як решта підписів (див. візуальну мову в
// CLAUDE.md): великі літери тут лишились від старого вигляду.
const RoleCardTitle = styled.div`
  flex: 0 0 auto;
  font-size: 13px;
  font-weight: 600;
  color: var(--muted);
`;
const RoleToggleButton = styled.button`
  flex: 0 0 auto;
  margin-left: auto;
  min-height: 36px;
  padding: 0 14px;
  border: 0;
  border-radius: 99px;
  background: var(--km-fill);
  color: var(--text);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  &:focus-visible { outline: none; box-shadow: 0 0 0 3px var(--km-accent-ring); }
`;
const RoleOptions = styled.div`display:flex;flex-wrap:wrap;gap:8px;`;
// Чіп ролі сам і є перемикачем: квадратик чекбокса всередині заливки
// дублював ту саму відповідь двічі. Справжній чекбокс лишається (клавіатура,
// екранний читач), але невидимий; вибір показують заливка й галочка.
const RoleOption = styled.label`
  position: relative;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  box-sizing: border-box;
  padding: 0 14px;
  border-radius: 99px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid ${({ $active }) => ($active ? 'var(--accent)' : 'transparent')};
  background: ${({ $active }) => ($active ? 'var(--km-action)' : 'var(--km-fill)')};
  color: ${({ $active }) => ($active ? 'var(--km-on-accent, #fff)' : 'var(--text)')};

  input { position: absolute; opacity: 0; width: 1px; height: 1px; margin: 0; pointer-events: none; }
  &:focus-within { box-shadow: 0 0 0 3px var(--km-accent-ring); }
  /* Роль, яку запропонував пошук («Хочу стати сурогатною мамою»), — рамкою,
     а не вибором: обирає людина сама, бо нова роль питає «замінити чи
     додати». */
  ${({ $suggested, $active }) => ($suggested && !$active ? 'border-color: var(--accent); box-shadow: 0 0 0 3px var(--km-accent-ring);' : '')}
`;
const RoleHint = styled.p`margin:12px 0 0;font-size:13px;line-height:1.45;color:var(--muted);`;
// Вибір ролі на посиланні для кандидаток — перше питання сторінки, тож він
// розгорнутий і крупний: два варіанти на всю ширину, мішень 48 px.
const CandidateRoleCard = styled.section`
  margin: ${CONTENT_SECTION_TOP_GAP}px var(--page-side) 16px;
  padding: 16px 18px 18px;
  background: var(--card);
  border-radius: var(--radius);
  box-shadow: var(--shadow);

  > h2 { margin: 0; font-size: 18px; font-weight: 700; color: var(--text); }
`;
const CandidateDialogBackdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(20, 16, 12, .45);
`;
const CandidateDialog = styled.div`
  width: min(420px, 100%);
  box-sizing: border-box;
  padding: 20px;
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: var(--shadow);
  color: var(--text);

  h2 { margin: 0 0 8px; font-size: 18px; font-weight: 700; }
  p { margin: 0 0 16px; font-size: 14px; line-height: 1.5; color: var(--muted); }
  b { color: var(--text); font-weight: 600; overflow-wrap: anywhere; }
`;
const CandidateDialogActions = styled.div`
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  text-align: center;
`;
const CandidateMethods = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 8px;
  margin-top: 12px;
`;
// Рівні кнопки, як у формі входу (`AuthMethodButton`): заливка без рамки.
const CandidateMethodButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 46px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--radius);
  background: var(--km-fill);
  color: var(--text);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  &:focus-visible { outline: none; box-shadow: 0 0 0 3px var(--km-accent-ring); }
  &:disabled { opacity: .6; cursor: default; }
`;
const CandidateOrEmail = styled.p`margin:14px 0 0;font-size:13px;color:var(--muted);text-align:center;`;
const CandidateRoleHint = styled.p`margin:6px 0 14px;font-size:13px;line-height:1.45;color:var(--muted);`;
const CandidateRoleGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px;
`;
const CandidateRoleOption = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 48px;
  padding: 0 10px;
  white-space: nowrap;
  border: 1px solid ${({ $active }) => ($active ? 'var(--accent)' : 'transparent')};
  border-radius: var(--radius);
  background: ${({ $active }) => ($active ? 'var(--km-action)' : 'var(--km-fill)')};
  color: ${({ $active }) => ($active ? 'var(--km-on-accent, #fff)' : 'var(--text)')};
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  &:focus-visible { outline: none; box-shadow: 0 0 0 3px var(--km-accent-ring); }
  &[data-missing='true'] { box-shadow: 0 0 0 2px var(--km-danger, #c0392b); }
`;
// Межа між двома анкетами однієї людини: друга стоїть під першою, і без
// підпису її розділи читались би як продовження першої.
// Заголовок анкети ролі — щабель вище за заголовок розділу (14 px), а не
// ще один дрібний підпис великими: 12 px великими літерами губились серед
// підписів полів (11 px, теж великими).
const AnketaDivider = styled.div`
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin: 28px var(--page-side) 12px;
  padding-top: 16px;
  border-top: 2px solid var(--border);

  small {
    flex-basis: 100%;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: .6px;
    text-transform: uppercase;
    color: var(--muted);
  }
  b { font-size: 18px; font-weight: 700; color: ${({ $hidden }) => ($hidden ? 'var(--muted)' : 'var(--text)')}; }
  span { font-size: 12px; color: var(--muted); }
`;
const PhotoSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: ${({ $isFirstContent }) => ($isFirstContent ? `${CONTENT_SECTION_TOP_GAP}px` : '0')} var(--page-side) 20px;
  padding: 14px 18px;
  background: var(--card);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  min-width: 0;
  scroll-margin-top: ${CONTENT_SECTION_TOP_GAP}px;
`;
const SubmitBtn = styled.button`
  width:100%;
  padding:16px;
  background:${({ $muted }) => ($muted ? 'var(--km-fill)' : 'var(--km-action)')};
  color:${({ $muted }) => ($muted ? 'var(--text)' : 'var(--km-on-accent, #fff)')};
  border:none;
  border-radius:var(--radius);
  font-size:16px;
  font-weight:700;
  cursor:pointer;
`;
const CustomOptionWrap = styled.div`margin-top:10px;`;
// Підпис уточнення під відповіддю — тихіше за підпис самого питання.
const FollowUpLabel = styled.div`
  margin-bottom:6px;
  font-size:12px;
  color:var(--muted);

  > span { opacity:.8; }
  > span::before { content:'· '; }
`;
// «Додайте ще: Telegram, Instagram…» під заповненими соцмережами.
const AddMoreRow = styled.div`
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  gap:6px;
  padding:14px 0;

  > span { flex-basis:100%; margin-bottom:2px; font-size:13px; color:var(--muted); }
`;
const AddMoreChip = styled.button`
  display:inline-flex;
  align-items:center;
  gap:5px;
  min-height:36px;
  padding:0 13px;
  border:0;
  border-radius:99px;
  background:var(--km-fill);
  color:var(--text);
  font:inherit;
  font-size:14px;
  cursor:pointer;

  svg { color:var(--muted); }
  &:focus-visible { outline:none; box-shadow:0 0 0 3px var(--km-accent-ring); }
`;
// Сума винагороди й валюта в одному рядку; валюта — доріжка «одне з
// кількох» з білим вибраним сегментом, як решта таких виборів.
// Поле суми не стискається нижче ширини підказки («Наприклад: 15000»): на
// телефоні перемикач валют забирав пів рядка, і підказка обрізалась до
// «Наприклад: 15(». Коли обом не вистачає місця, валюта переноситься під поле.
const RewardRow = styled.div`
  display:flex;
  flex-wrap:wrap;
  align-items:stretch;
  gap:8px;

  > :first-child { flex:1 1 13em; min-width:0; }
`;
const CurrencyTrack = styled.div`
  flex:none;
  display:inline-flex;
  gap:2px;
  padding:3px;
  border-radius:12px;
  background:var(--km-fill);
`;
const CurrencySegment = styled.button`
  min-width:40px;
  padding:0 8px;
  border:0;
  border-radius:9px;
  background:${({ $active }) => ($active ? 'var(--card)' : 'transparent')};
  box-shadow:${({ $active }) => ($active ? '0 1px 2px rgba(28, 27, 26, 0.12)' : 'none')};
  color:${({ $active }) => ($active ? 'var(--text)' : 'var(--muted)')};
  font:inherit;
  font-size:15px;
  font-weight:${({ $active }) => ($active ? 700 : 500)};
  cursor:pointer;
`;
const RewardLegacyNote = styled.div`
  margin-top:10px;
  font-size:13px;
  line-height:1.45;
  color:var(--muted);

  > q { color:var(--text); }
  > button {
    margin-left:6px;
    padding:0;
    border:0;
    background:transparent;
    color:var(--km-accent-text, var(--accent));
    font:inherit;
    font-weight:600;
    cursor:pointer;
  }
`;

const AuthCard = styled(FirstContentCard)``;
const hintPulse = keyframes`
  0%, 100% { transform: translateX(0) scale(1); }
  25% { transform: translateX(-2px) scale(1.02); }
  50% { transform: translateX(2px) scale(1.03); }
  75% { transform: translateX(-1px) scale(1.02); }
`;
const StatusBadge = styled.button`
  flex: 0 0 auto;
  white-space: nowrap;
  border: none;
  font-size: 12px;
  font-weight: 500;
  padding: 5px 12px;
  border-radius: 99px;
  /* Неопублікована анкета — звичайний стан нової анкети, а не помилка:
     червоний тут лякав кожного, хто щойно зареєструвався. Червоним лишається
     лише «Логін не відбувся» — це справді збій. */
  /* Кольори — з токенів теми: світло-мʼятна пігулка з #EBF8EF у темній темі
     світилась плямою на темній шапці. */
  background: ${({ $published, $error }) => ($error ? 'var(--km-danger-bg)' : $published ? 'var(--km-success-bg)' : 'var(--km-fill)')};
  color: ${({ $published, $error }) => ($error ? 'var(--km-danger)' : $published ? 'var(--km-success-text)' : 'var(--muted)')};
  cursor: ${({ $clickable }) => ($clickable ? 'pointer' : 'default')};
  /* Лише для обраних — не зелене «опубліковано для всіх»: колір акценту й
     замок, щоб із першого погляду було видно, що коло обмежене. */
  ${({ $restricted }) => ($restricted ? `
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: var(--km-accent-light);
    color: var(--km-accent-text);
  ` : '')}
`;
/*
 * Чіп угорі «Мого профілю», поки анкету видно лише обраним (публікація «лише
 * для вподобаних», `utils/likedAudience`). Режим міняє те, хто бачить анкету,
 * а блок «Публікація» стоїть аж під останньою секцією — тож нагадування живе
 * там, куди людина дивиться щоразу: під шапкою. Дотик веде до «Публікації»,
 * де режим і змінюють.
 */
const LikedAudienceChip = styled.button`
  display: flex;
  align-items: center;
  gap: 12px;
  width: calc(100% - 2 * var(--page-side));
  margin: 10px var(--page-side) 12px;
  padding: 10px 12px 10px 14px;
  border: 1.5px solid rgba(201, 96, 15,0.35);
  border-radius: 14px;
  background: rgba(201, 96, 15,0.08);
  color: var(--text);
  font-family: inherit;
  text-align: left;
  cursor: pointer;

  > svg { flex: none; color: #C25E0C; }
`;
const LikedAudienceChipIcon = styled.span`
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #C9600F;
  color: #fff;
`;
const LikedAudienceChipText = styled.span`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1 1 auto;
  min-width: 0;

  > b { font-size: 14px; font-weight: 700; line-height: 1.3; }
  > span { font-size: 12.5px; line-height: 1.4; color: var(--muted); }
`;
const HighlightableLabel = styled(Label)`
  display: inline-block;
  ${({ $active }) => $active && css`
    color: var(--accent);
    animation: ${hintPulse} .45s ease-in-out;
  `}
`;

const AuthIntro = styled.p`
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--muted);
`;
const AuthField = styled(Field)`
  ${({ $missing }) => $missing && `
    ${Input} {
      border-color: #D44;
      box-shadow: 0 0 0 3px rgba(221, 68, 68, .1);
    }
  `}
`;
const PasswordToggleButton = styled.button`
  position: absolute;
  top: 50%;
  right: 8px;
  transform: translateY(-50%);
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--muted);
  cursor: pointer;

  &:hover {
    color: var(--text);
  }
`;
const TermsRow = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 14px 0;
  border-radius: 12px;
  ${({ $missing, $active }) => ($missing || $active) && css`
    margin: 8px 0;
    padding: 14px 12px;
    background: rgba(221, 68, 68, .06);
    box-shadow: 0 0 0 3px rgba(221, 68, 68, .1);
    animation: ${hintPulse} .45s ease-in-out;
  `}
`;
const TermsCheckbox = styled.input`
  width: 18px;
  height: 18px;
  margin-top: 2px;
  accent-color: var(--accent);
  flex-shrink: 0;
  ${({ $missing, $active }) => ($missing || $active) && `
    outline: 2px solid #D44;
    outline-offset: 2px;
  `}
`;
const TermsText = styled.div`
  font-size: 13px;
  line-height: 1.45;
  color: var(--text);
`;
const TermsButton = styled.button`
  border: none;
  background: transparent;
  color: var(--accent);
  font-weight: 700;
  padding: 0;
  cursor: pointer;
  text-decoration: none;
`;
const AuthActionButton = styled(SubmitBtn)`
  margin: 4px 0 20px;
  ${({ $active }) => $active && css`
    animation: ${hintPulse} .45s ease-in-out;
    box-shadow: 0 0 0 4px rgba(201, 96, 15, .16);
  `}
`;

const baseSections = [
  { key: 'personal', title: '👤 Особисті дані', fields: ['name', 'surname', 'fathersname', 'phone', 'birth', 'country', 'region', 'city', 'maritalStatus', 'spouseConsent'] },
  // «Перший день останньої менструації» — у самому кінці розділу. Стояв він
  // одразу за кров'ю, першим питанням після обовʼязкових, і не відповіла на
  // нього жодна з трьох СМ 23.10: інтимна дата без пояснення, у картці її не
  // видно, а потрібна вона лише графіку програми. Питання, за якими агенція
  // обирає (ускладнення, досвід, пологи, кесарів), тепер ідуть одразу за
  // зростом, вагою й кров'ю.
  { key: 'medical', title: '🏥 Медична інформація', fields: ['height', 'weight', 'blood', 'surgeries', 'chronicDiseases', 'allergy', 'healthComplications', 'surrogacyExperience', 'ownKids', 'lastDelivery', 'csection', 'embryoTransfer'] },
  // Готовність до програми — окремим розділом одразу за медичним: «Де ви
  // готові проходити програму» агенція питає першим, коли підбирає програму,
  // а серед медичних питань його не було зовсім. Сюди ж — винагорода, інтерес
  // донорки до програми СМ і день місячних: той міняється щомісяця, тож це
  // не факт анкети, а подробиця для графіка найближчої програми, і
  // публікацію він не тримає.
  { key: 'program', title: '🤝 Готовність до програми', fields: ['programPlace', 'reward', 'surrogacyProgramInterest', 'lastCycle'] },
  { key: 'appearance', title: '✨ Зовнішність', fields: ['eyeColor', 'hairColor', 'hairStructure', 'bodyType', 'faceShape', 'noseShape', 'lipsShape', 'chin', 'clothingSize', 'shoeSize', 'breastSize', 'glasses', 'race'] },
  // VK прибрано: мережа заблокована в Україні з 2017 року, і поле для неї в
  // анкеті читалось як знак, чий це застосунок. Уже записане значення з
  // анкети не зникає — його просто більше не пропонують вводити.
  //
  // Сайт — теж тут: окремий блок «Послуги й досвід», де він стояв, прибрано
  // (його не заповнював ніхто), а сайт — такий самий спосіб знайти людину,
  // як і сторінка в мережі. Показується він лише агенції й клініці.
  //
  // «Про себе» стоїть перед «Соцмережами», а не після: куріння, алкоголь і
  // розповідь важать для агенції більше за мережі, а останній розділ анкети
  // найчастіше лишається недописаним — СМ 23.10 вписала Telegram у мережах і
  // до «Про себе» вже не дійшла. Вкладка «Про себе» на телефоні ще й
  // ховалась за краєм.
  { key: 'lifestyle', title: '🌿 Спосіб життя', fields: ['smoking', 'alcohol', 'sport', 'education', 'profession', 'hobbies', 'twinsInFamily', 'moreInfo_main'] },
  { key: 'social', title: '📱 Соцмережі', fields: ['telegram', 'facebook', 'instagram', 'tiktok', 'twitter', 'linkedin', 'youtube', 'website'] },
];

const MY_PROFILE_DATE_FIELDS = new Set(['birth', 'lastDelivery', 'lastCycle']);
// Дати минулих подій. Майбутня чи неіснуюча дата в них — описка, а не
// відповідь: поле з такою датою заповненим не рахується, і «Варто дописати»
// веде людину назад до нього (`readPastDateIssue`).
const PAST_DATE_FIELDS = new Set(['lastDelivery', 'lastCycle']);
// Що «Варто дописати» під смужкою називає першим: те, за чим агенція обирає
// донорку чи СМ, — пологи, кесарів, ускладнення, досвід, звички. Порядок
// форми тут не годився: першими порожніми в ньому стоять по батькові й
// область, і підказка вела б до полів, яких у картці майже не видно.
// «Де ви готові проходити програму» — першим: без нього агенція не знає, чи
// пропонувати програму в іншому місті чи країні.
const NEXT_FIELD_PRIORITY = [
  'programPlace',
  // За цим програми відсіюють найчастіше, а публікацію донорки воно не тримає.
  'birth', 'height', 'weight', 'blood', 'city',
  'ownKids', 'lastDelivery', 'csection', 'healthComplications', 'surrogacyExperience',
  'smoking', 'alcohol', 'moreInfo_main', 'reward',
];
// Чого «Варто дописати» не пропонує зовсім: пошта — це логін, а по батькові
// й область картці нічого не додають.
const NEXT_FIELD_SKIPPED = new Set(['email', 'fathersname', 'region']);
// Дату останніх пологів «Варто дописати» пропонує завжди, поки вона порожня,
// — і до публікаційного мінімуму теж, і понад ліміт трьох підказок: її
// пропустили всі три СМ 23.10, а саме за нею агенція рахує, коли можлива
// програма (на прохання власниці продукту). День місячних тут стояв поруч і
// пішов: він міняється щомісяця, тож це не пропуск в анкеті, а подробиця
// для графіка найближчої програми (розділ «Готовність до програми»).
const ALWAYS_SUGGESTED_FIELDS = ['lastDelivery'];
// Чого не рахує повнота анкети: день місячних застаріває за місяць, і
// анкета, заповнена вчора на 100 %, сьогодні не стала гіршою.
const COMPLETENESS_SKIPPED_FIELDS = new Set(['lastCycle']);
// Поля власних розділів ролі, які теж рахує повнота анкети: «Як шукаєте»
// батьків і програми. Поки власні розділи відкидались цілком, анкета батьків
// показувала 100 % з порожнім «Як шукаєте», а агенція — без жодної програми.
// «Де програма» сюди не входить: це старе поле, видне, лише поки записане.
const CUSTOM_COMPLETENESS_FIELDS = new Set(['seeking', 'parentVia', 'programs']);
const CUSTOM_FIELD_LABELS = { seeking: 'Кого шукаєте', parentVia: 'Як шукаєте' };
// Що можна не заповнювати перед публікацією. Із контактів обовʼязковий лише
// телефон — Telegram, Instagram, сайт і решта є не в кожного, і порожнє поле
// мережі, якою людина не користується, не має тримати анкету поза стрічкою.
// Винагорода — розповідь, а не обовʼязкова цифра; по батькові є не в кожної,
// а дата циклу — подробиця для програми, а не умова публікації.
const OPTIONAL_PROFILE_FIELDS = new Set([
  'telegram', 'facebook', 'instagram', 'tiktok', 'twitter', 'linkedin', 'youtube', 'website', 'vk',
  'reward', 'fathersname', 'lastCycle',
]);
// Поля особистої анкети, які публікацію тримають лише за переліком ролі
// (`listPersonPublishFields`): решта робить анкету повнішою, але не обовʼязкова.
// Пошта — логін: хто увійшов телефоном чи через Telegram, її не має.
const PERSON_ANKETA_FIELDS = new Set(['email', ...baseSections
  .filter(section => section.key !== 'social')
  .flatMap(section => section.fields)]);
// Скільки назв полів називає тост; решту — числом.
const MISSING_FIELDS_TOAST_LIMIT = 4;
/*
 * «Свій варіант» — лише там, де відповідь справді не вкладається у варіанти:
 * етнічна група буває змішаною, шлюб — у процесі розлучення, а кесаревих у
 * СМ буває й три-чотири (чіпи — лише до двох). Стояв він біля пʼятнадцяти
 * питань, від форми носа до куріння, і щоразу питав людину, чи її відповідь
 * «особлива», — а картка своєї відповіді в речення не ставить
 * (`utils/profileSentences`). Перелік затвердила власниця продукту. Записану
 * колись свою відповідь форма показує й далі (`hasCustomValue`), інакше вона
 * зникла б з екрана.
 *
 * Уточнення тепер живуть після відповіді, якої стосуються: «Так» в операціях
 * чи алергіях відкриває «Що саме?» (`YES_WITH_DETAILS_FIELDS`), «За кордоном»
 * — країни (`FOLLOW_UP_FIELDS`).
 */
const CUSTOM_OPTION_FIELDS = new Set(['race', 'maritalStatus', 'csection']);
// Поле-уточнення, яке відкривається після відповіді основного поля, і
// відповіді, після яких воно потрібне.
const FOLLOW_UP_FIELDS = Object.freeze({
  programPlace: { name: 'programPlaceNote', label: 'Які країни?', when: value => parseProgramPlaces(value).includes('abroad') },
});
const FOLLOW_UP_FIELD_NAMES = Object.values(FOLLOW_UP_FIELDS).map(followUp => followUp.name);

// Підпис прикладу («Наприклад: …») — `utils/examplePlaceholder`: той самий
// і в чернетці, і в доповненні картки.

// Поля-обʼєкти розділів батьків (`roleSections`). Програм тут немає: вони
// лежать окремо (`utils/programsStore`), а не в анкеті.
const OBJECT_PROFILE_FIELDS = new Set(['parentPreferences', 'services']);

// Поля особистої анкети — усе, крім «Особистих даних» і «Соцмереж»: ті
// належать людині, а не ролі, і при кількох ролях стоять над анкетами одним
// спільним блоком. Тут колись був перелік-виняток, у якому бракувало по
// батькові, дати народження й сімейного стану, — і «очистити анкету СМ»
// стирало їх у людини, яка лишалась ще й агенцією.
const DONOR_ROLE_FIELDS = new Set([
  ...baseSections
    .filter(section => !['personal', 'social'].includes(section.key))
    .flatMap(section => section.fields),
  ...FOLLOW_UP_FIELD_NAMES,
]);
const PARENT_ROLE_FIELDS = new Set(['seeking', 'programLocation', 'parentVia', 'parentPreferences', 'services']);

// Батьки підписуються одним рядком «Як до вас звертатись» («Олена й
// Андрій»), і поле «Прізвище» під ним лишалось без відповіді. Записане
// прізвище з анкети не зникає.
const PARENT_ONLY_HIDDEN_FIELDS = new Set(['surname']);

// Область батькам не пропонується: місто вже каже, де людина, — так само, як
// агенції й клініці (`ORGANISATION_SKIPPED_FIELDS`). Записане значення поле не
// ховає, і публікацію воно не тримає.
const PARENT_ONLY_SKIPPED_FIELDS = new Set(['region']);
const PARENT_ONLY_OPTIONAL_FIELDS = new Set([...OPTIONAL_PROFILE_FIELDS, ...PARENT_ONLY_SKIPPED_FIELDS]);
// Анкету агенції чи клініки публікацію тримають лише телефон і програми:
// назва, контактна особа, пошта, країна, місто й «Про агенцію» — на прохання
// власниці продукту не обовʼязкові. Агенція з одним телефоном і програмою
// вже має що показати донорці, а шість порожніх полів тримали її поза
// стрічкою. Поля лишаються в анкеті й рахуються в повноті.
const ORGANISATION_ONLY_OPTIONAL_FIELDS = new Set([
  ...OPTIONAL_PROFILE_FIELDS,
  'name', 'agencyName', 'surname', 'email', 'country', 'city', 'moreInfo_main',
]);

// TikTok тут був і повернувся: донорки й СМ ведуть його не рідше за
// Instagram, і саме там агенції їх і знаходять.
const PERSON_HIDDEN_SOCIAL_FIELDS = new Set(['twitter', 'linkedin', 'youtube']);

// Агенції й клініці без особистої ролі не пропонуються область (місто її
// вже каже, а в стрічці стоїть саме місто) і мережі, якими агенції в
// Україні не шукають (Twitter, LinkedIn, YouTube). Анкета агенції мусить
// заповнюватись за хвилину: кожне зайве поле — ще один привід не
// дозаповнити її зовсім. Записане значення поле не ховає.
const ORGANISATION_SKIPPED_FIELDS = new Set(['region', 'twitter', 'linkedin', 'youtube']);

const visibleNonDonorFields = new Set(['name','surname','email','phone','telegram','facebook','instagram','tiktok','country','region','city','moreInfo_main','website']);

// Сайт — лише агенції й клініці: донорці це поле тільки знижувало б відсоток
// заповненості.
const ORGANISATION_ONLY_FIELDS = new Set(['website']);
const PERSON_ROLES = ['ed', 'sm'];
// Розділи, які належать людині, а не ролі: при кількох ролях вони стоять один
// раз над анкетами ролей.
const SHARED_SECTION_KEYS = new Set(['personal', 'social']);
const ORGANISATION_ROLES = ['ag', 'cl'];
// Поля спільних розділів, які питають лише в донорки й СМ
// (`listMissingRequiredFields` для анкети іншої ролі їх не вимагає).
const personSharedFieldNames = new Set(baseSections
  .filter(section => SHARED_SECTION_KEYS.has(section.key))
  .flatMap(section => section.fields)
  .filter(name => !visibleNonDonorFields.has(name)));
// Чого не питають у сурогатної мами, якщо донорської анкети в людини немає.
//
// Обидві ролі ділили одну анкету (`PERSON_ROLES`), і СМ заповнювала 49 полів
// донорки: форму носа, губ і підборіддя, розмір грудей, окуляри — за ними
// обирають донорку ооцитів, а не сурогатну маму, — та ще й питання «Чи
// розглядаєте участь у програмі сурогатного материнства?», поставлене самій
// сурогатній мамі. Лишається те, за чим СМ справді шукають: вагітності й
// пологи, здоровʼя, зріст і вага, досвід, винагорода, куріння й алкоголь, «Про
// себе». Записані значення з анкети не зникають — їх лише перестають питати.
const SURROGATE_HIDDEN_FIELDS = new Set([
  'eyeColor', 'hairColor', 'hairStructure', 'bodyType', 'faceShape', 'noseShape',
  'lipsShape', 'chin', 'clothingSize', 'shoeSize', 'breastSize', 'glasses', 'race',
  'sport', 'education', 'profession', 'hobbies', 'twinsInFamily', 'surrogacyProgramInterest',
  // Алергії, хронічні захворювання й перенесені операції СМ не питаємо:
  // про здоровʼя для програми СМ каже «Ускладнення здоровʼя, вагітності,
  // пологів» (`healthComplications`), а решту перевіряє клініка обстеженням.
  'allergy', 'chronicDiseases', 'surgeries',
]);
// Чого не питають у донорки ооцитів, якщо анкети СМ у людини немає: досвід
// сурогатного материнства — питання до сурогатної мами, а донорка ооцитів
// читала його як помилку анкети. «Чи розглядаєте участь у програмі СМ»
// (`surrogacyProgramInterest`) лишається — це питання саме до донорки.
// Записане значення з анкети не зникає.
const DONOR_HIDDEN_FIELDS = new Set(['surrogacyExperience', 'embryoTransfer', 'spouseConsent']);
// Назва анкети в рядку «Публікації» — «Анкета донора», а не голе «Донор
// ооцитів»: публікується анкета, а не роль.
const MY_PROFILE_ANKETA_LABELS = {
  ed: 'Анкета донора',
  sm: 'Анкета сурогатної мами',
  ag: 'Анкета агенції',
  cl: 'Анкета клініки',
  ip: 'Анкета батьків',
};
const KNOWN_ROLES = new Set(PROFILE_ROLE_OPTIONS.map(option => option.value));

// Поля «Мого профілю», яких немає в спільному `pickerFields`: той перелік
// малює десяток інших екранів, і чіпати його заради одного поля не можна.
const MY_PROFILE_EXTRA_FIELDS = [
  { name: 'website', label: 'Сайт', ukrainian: 'Сайт', placeholder: 'https://', svg: 'no' },
  // Назва агенції чи клініки окремо від імені людини — для тих, у кого
  // ролей дві (донорка, яка ще й агентка). Див. `roleSectionsFor`.
  { name: 'agencyName', label: 'Назва агенції', ukrainian: 'Назва агенції', placeholder: 'Наприклад: Мрія Донорства', svg: 'no' },
  // По батькові — у донорки й СМ (ключ `fathersname`, той самий, що в
  // адмінці й імпорті).
  { name: 'fathersname', label: 'По батькові', ukrainian: 'По батькові', placeholder: 'Наприклад: Олександрівна', svg: 'no' },
  // Перший день останньої менструації — ключ `lastCycle`, той самий, з яким
  // працює адмінка (`fieldLastCycle`); нового ключа не заводимо.
  { name: 'lastCycle', label: 'Перший день останньої менструації', ukrainian: 'Перший день останньої менструації', placeholder: 'дд.мм.рррр', svg: 'no' },
  { name: 'healthComplications', label: 'Ускладнення здоровʼя, вагітності, пологів', ukrainian: 'Ускладнення здоровʼя, вагітності, пологів', placeholder: 'Опишіть, що саме', svg: 'no', options: [{ placeholder: 'No', ukrainian: 'Ні' }] },
  // Де людина готова проходити програму — коди через кому
  // (`utils/profileAnswers`), кілька відповідей разом.
  { name: 'programPlace', label: 'Де ви готові проходити програму?', ukrainian: 'Де ви готові проходити програму?', placeholder: '', svg: 'no' },
];

/**
 * Ролі анкети по порядку, основна — остання (так її читає стрічка,
 * `resolveViewerCurrentRole`).
 *
 * Картка не несе сховану роль (`hiddenRoles`), тож ролі з картки
 * доповнюються схованими. Порядок береться з анкети, коли вона каже про ті
 * самі ролі: інакше, сховавши основну роль, людина бачила б, як основною
 * стає друга.
 */
export const resolveMyProfileRoles = ({ cardRole, storedRole, hiddenRoles }) => {
  const fromCard = listViewerRoles(cardRole).filter(role => KNOWN_ROLES.has(role));
  const hidden = parseHiddenRoles(hiddenRoles).filter(role => KNOWN_ROLES.has(role));
  const combined = [...hidden.filter(role => !fromCard.includes(role)), ...fromCard];
  const stored = [...new Set(listViewerRoles(storedRole).filter(role => KNOWN_ROLES.has(role)))];
  if (stored.length === combined.length && stored.every(role => combined.includes(role))) return stored;
  return [...new Set(combined)];
};

/**
 * Чого «очистити все» не чіпає.
 *
 * Пошта — це логін, а не поле анкети: стерши її, людина втратила б вхід у
 * власний профіль, і «очистити» перетворилось би на «видалити акаунт», якого
 * ніхто не просив. Пароль і `userId` тут узагалі не поля форми, а роль
 * зберігається окремим шляхом (`updateProfileRole`) і порожнім рядком не
 * буває.
 */
const CLEAR_ALL_PROTECTED_FIELDS = new Set([
  'email',
  'password',
  'userId',
  'userRole',
  'role',
  'publish',
  'publishAudience',
]);

// Ким людина заявляє себе в матчингу — той самий перелік, що й на реєстрації
// (`utils/profileRoleOptions`).
const MY_PROFILE_ROLE_OPTIONS = PROFILE_ROLE_OPTIONS;
const readMyProfileDraft = () => {
  const savedDraft = localStorage.getItem(MY_PROFILE_DRAFT_STORAGE_KEY);
  if (!savedDraft) return null;

  try {
    const parsedDraft = JSON.parse(savedDraft);
    if (!parsedDraft || typeof parsedDraft !== 'object' || Array.isArray(parsedDraft)) {
      return null;
    }

    const {
      password: _password,
      userId: _userId,
      publish: _publish,
      publishAudience: _publishAudience,
      ...draftFields
    } = parsedDraft;
    return { ...draftFields, password: '' };
  } catch (error) {
    console.warn('Failed to load MyProfile draft.', error);
    localStorage.removeItem(MY_PROFILE_DRAFT_STORAGE_KEY);
    return null;
  }
};

// Одне нагадування кандидатці, що лишилось для збереження анкети: увійти
// будь-яким способом і погодитись з умовами. Telegram називаємо лише тоді, коли
// його кнопка є на сторінці (збірка знає бота, `isTelegramLoginAvailable`):
// без неї тост посилав людину до кнопки, якої не існує.
const candidateAuthReminder = (miss, email, { telegram = false } = {}) => {
  const parts = [];
  if (miss.email) parts.push(email ? 'правильну пошту' : 'пошту');
  if (miss.password) parts.push('пароль');
  const providers = telegram ? 'Telegram чи Google' : 'Google';
  const fill = parts.length
    ? `увійдіть через ${providers} або вкажіть ${parts.join(' і ')}`
    : '';
  const agree = miss.terms ? 'погодьтесь з умовами' : '';
  return `Щоб зберегти анкету, ${[fill, agree].filter(Boolean).join(' та ')}.`;
};

// `?role=sm` / `?role=ed` у посиланні для кандидаток обирає роль наперед
// (людина однаково може її змінити) — і лише тоді, коли в чернетці ролі ще
// немає: роль, яку людина вже обрала на цьому пристрої, важить більше за
// посилання (рішення власниці продукту, 26.11). Роль лягає і в чернетку пристрою одразу, ще до першого рендера:
// перша відповідь Firebase («гостя немає») скидає стан і піднімає його саме з
// чернетки (`resetAuthenticatedProfileState` → `restoreLocalDraft`), тож роль,
// поставлена ефектом, до неї не доживала.

const seedCandidateDraftRole = draft => {
  const currentRole = String(draft?.userRole || draft?.role || '').trim().toLowerCase();
  if (CANDIDATE_ANKETA_ROLES.includes(currentRole)) return draft;
  const urlRole = readCandidateRoleFromSearch(typeof window === 'undefined' ? '' : window.location.search);
  if (!urlRole) return draft;
  const seeded = { ...draft, userRole: urlRole, role: urlRole };
  try {
    const { password: _password, ...stored } = seeded;
    localStorage.setItem(MY_PROFILE_DRAFT_STORAGE_KEY, JSON.stringify(stored));
  } catch (error) {
    // Без сховища роль однаково стоїть у стані сторінки.
  }
  return seeded;
};

const buildMyProfileDraft = profileState => {
  const { password: _password, userId: _userId, publish: _publish, ...draftState } = profileState || {};
  return draftState;
};

/*
 * Бажана винагорода — сума, валюта й «Хочу обговорити» (`utils/profileAnswers`).
 *
 * Тут було текстове поле, і в ньому писали що завгодно: «від 1000 $,
 * залежить від програми», «1350», «обговорюється» — агенція не могла ні
 * порівняти суми, ні зрозуміти, чи «1350» — це долари. Записується так само
 * рядком (`15000 $`, `Negotiable`), тож поле в базі й картка лишились ті самі.
 * Старий текст форма не перекручує: він стоїть під полем, доки людина не
 * вкаже суму чи не зітре його.
 */
const RewardField = ({ value, placeholder, language, missing, hintId, onCommit }) => {
  const parsed = parseRewardValue(value);
  const [amount, setAmount] = useState(parsed.kind === 'amount' ? String(parsed.amount) : '');
  const [currency, setCurrency] = useState(parsed.kind === 'amount' ? parsed.currency : DEFAULT_REWARD_CURRENCY);
  // Анкета приїжджає з бази вже після першого рендера.
  useEffect(() => {
    const next = parseRewardValue(value);
    if (next.kind === 'amount') {
      setAmount(String(next.amount));
      setCurrency(next.currency);
    } else if (next.kind === 'negotiable' || next.kind === 'empty') {
      setAmount('');
    }
  }, [value]);

  const negotiable = parsed.kind === 'negotiable' && !amount;
  const commitAmount = (nextAmount, nextCurrency) => {
    const composed = composeRewardValue({ amount: nextAmount, currency: nextCurrency });
    if (composed) {
      if (composed !== value) onCommit(composed);
      return;
    }
    // Стерта сума стирає й записану суму, а не старий текст і не «обговорити».
    if (parsed.kind === 'amount') onCommit('');
  };

  return <>
    <RewardRow>
      <FieldControl>
        <Input
          id={fieldControlId('reward')}
          value={amount}
          inputMode="decimal"
          $missing={missing}
          placeholder={placeholder}
          aria-describedby={hintId}
          aria-invalid={missing || undefined}
          onChange={event => setAmount(event.target.value.replace(/[^\d\s.,]/g, ''))}
          onBlur={event => commitAmount(event.target.value, currency)}
        />
      </FieldControl>
      <CurrencyTrack role="radiogroup" aria-label={uiText('Валюта', language)}>
        {REWARD_CURRENCIES.map(sign => (
          <CurrencySegment
            key={sign}
            type="button"
            role="radio"
            aria-checked={currency === sign}
            $active={currency === sign}
            onMouseDown={event => event.preventDefault()}
            onClick={() => {
              setCurrency(sign);
              if (amount) commitAmount(amount, sign);
            }}
          >
            {sign}
          </CurrencySegment>
        ))}
      </CurrencyTrack>
    </RewardRow>
    <ChipRow style={{ marginTop: 10 }}>
      <Chip
        type="button"
        selected={negotiable}
        aria-pressed={negotiable}
        onClick={() => {
          setAmount('');
          onCommit(negotiable ? '' : REWARD_NEGOTIABLE);
        }}
      >
        {negotiable ? <FaCheck size={11} aria-hidden="true" /> : null}
        {uiText('Хочу обговорити', language)}
      </Chip>
    </ChipRow>
    {parsed.kind === 'text' ? (
      <RewardLegacyNote>
        {uiText('Зараз в анкеті:', language)} <q>{parsed.text}</q>
        <button type="button" onClick={() => onCommit('')}>{uiText('Стерти', language)}</button>
      </RewardLegacyNote>
    ) : null}
  </>;
};

const getStoredAuthenticatedOwnerId = () => (
  localStorage.getItem('isLoggedIn') === 'true' ? localStorage.getItem('ownerId') || '' : ''
);

const normalizeMyProfileData = (data = {}) => Object.entries(data).reduce((acc, [key, value]) => {
  if (key === 'password') {
    return acc;
  }

  if (key === 'photos' && Array.isArray(value)) {
    acc[key] = value;
    return acc;
  }

  const current = Array.isArray(value)
    ? (value.length > 0 ? value[value.length - 1] : '')
    : value;
  // У базі дата лежить як `РРРР-ММ-ДД`, а поле просить `дд.мм.рррр` — і
  // саме в ньому людина її вводила. Показувати ISO означало б і збивати
  // людину з пантелику, і віддавати в розбір поля формат, якого воно не чекає.
  acc[key] = MY_PROFILE_DATE_FIELDS.has(key) && typeof current === 'string'
    ? formatDateToDisplay(current)
    : current;
  return acc;
}, {});

// Анкета з бази (чи з памʼяті пристрою — та сама форма) → значення форми й
// ролі. Один шлях на обидва джерела, щоб кешований показ не розходився зі
// свіжим.
// Незбережені правки для показу: кілька номерів телефону чекають запису
// масивом, а поле показує поточний.
const pendingFieldsForView = uid => {
  const { fields } = readPendingProfileEdits(uid);
  return Array.isArray(fields.phone) ? { ...fields, phone: getCurrentValue(fields.phone) } : fields;
};

const buildMyProfileView = existingData => {
  // Роль показуємо ту саму, за якою гортає стрічка, — з картки: її несе
  // `role` зведеної анкети. Колись форма брала роль з Firestore, куди її
  // переписував кожен вхід, хоч людина обирала іншу тут же, у «Хто ви».
  const cardRole = existingData.role ?? null;
  const loadedProfile = normalizeMyProfileData(existingData);
  const currentCardRole = resolveViewerCurrentRole(cardRole);
  const roles = resolveMyProfileRoles({
    cardRole,
    storedRole: existingData?.userRole,
    hiddenRoles: existingData?.hiddenRoles,
  });
  const primaryRole = roles[roles.length - 1] || currentCardRole;
  if (primaryRole) {
    loadedProfile.userRole = primaryRole;
    loadedProfile.role = primaryRole;
  }
  // `publish: false` з бази — це картка з `feedDate: false`, тобто чийсь явний
  // вибір: самого `publishAudience` вузли анкети не тримають (`audience` —
  // похідна картки).
  if (existingData.publish === false && !isLikedAudienceProfile(existingData)) {
    loadedProfile.publishAudience = NOBODY_AUDIENCE;
  }
  return { loadedProfile, roles };
};

// Анкета, прочитана чи записана минулого разу (`utils/myProfileCache`): з нею
// сторінка зʼявляється одразу, а не після заставки на час читання бази.
const readCachedMyProfileView = () => {
  const uid = auth.currentUser?.uid || getStoredAuthenticatedOwnerId();
  const data = readMyProfileCache(uid);
  if (!data) return null;
  const view = buildMyProfileView(data);
  // Незбережене з минулої вкладки (`utils/myProfilePendingEdits`) — поверх
  // кеша: людина бачить свою правку, а не те, що встигла записати база.
  return { uid, ...view, loadedProfile: { ...view.loadedProfile, ...pendingFieldsForView(uid) } };
};

// Чи є в браузера мережа — для плашки «Ще не збережено». Звʼязок із базою
// тут не слухається: «Мій профіль» не тримає підписки на `.info/connected`, а
// без мережі запис однаково висить у памʼяті вкладки.
const subscribeBrowserOnline = listener => {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
};
const getBrowserOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

const PendingEditsNotice = styled.div`
  margin: 8px var(--page-side) 0;
  padding: 10px 12px;
  border-radius: 12px;
  font-size: 13px;
  line-height: 1.4;
  color: var(--text);
  background: var(--km-fill, rgba(0, 0, 0, 0.05));
`;

export const MyProfile = ({ candidate = false, adminProfile = null } = {}) => {
  // «Мій профіль» — той самий набір полів, що й картка в матчингу, тож і мова
  // в нього та сама: підписи, чіпи варіантів, заголовки блоків і тости.
  const { language: appLanguage } = useAppSettings();
  // Посилання для кандидаток — лише українською: його надсилають вузькому
  // колу (донорки й СМ), і перемикач мови там лише плутав би.
  const language = candidate ? 'uk' : appLanguage;
  const [cachedProfileView] = useState(() => adminProfile ? null : readCachedMyProfileView());
  const [ownState, setOwnState] = useState(() => (adminProfile ? normalizeMyProfileData(adminProfile.state) : cachedProfileView
    ? { userRole: 'ed', ...cachedProfileView.loadedProfile, userId: cachedProfileView.uid }
    : (candidate ? seedCandidateDraftRole(readMyProfileDraft() || {}) : readMyProfileDraft() || {})));
  const state = ownState;
  const setState = setOwnState;
  const adminProfileState = adminProfile?.state;
  useEffect(() => {
    if (adminProfileState) setOwnState(normalizeMyProfileData(adminProfileState));
  }, [adminProfileState]);
  const isAdminEditor = Boolean(adminProfile);
  const navigate = useNavigate();
  const location = useLocation();
  const currentUid = auth.currentUser?.uid || getStoredAuthenticatedOwnerId();
  const access = resolveAccess({
    uid: currentUid,
  });
  const isAdmin = access.isAdmin;
  const navHeaderTarget = usePrimaryNavigationHeaderTarget();
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [isClearingProfile, setIsClearingProfile] = useState(false);
  // Скільки людей зараз бачать анкету, відкриту лише вподобаним (`null` —
  // ще не знаємо).
  const [likedAudienceCount, setLikedAudienceCount] = useState(null);
  const likedAudienceReconciledForRef = useRef('');
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [userId, setUserId] = useState(() => cachedProfileView?.uid || '');
  // Правки, які база ще не прийняла (`utils/myProfilePendingEdits`): без
  // мережі поле виглядає збереженим, а запис чекає. Людина мусить знати, що
  // правка не загубилась, але й що база її ще не має.
  const pendingEditsUid = userId || state.userId || '';
  const pendingEditsCount = useSyncExternalStore(
    subscribePendingProfileEdits,
    () => countPendingProfileEdits(pendingEditsUid),
  );
  const browserOnline = useSyncExternalStore(subscribeBrowserOnline, getBrowserOnline);
  const [activeTab, setActiveTab] = useState('auth');
  const [editingProgram, setEditingProgram] = useState(false);
  const [stickyHeight, setStickyHeight] = useState(0);
  const [customOptionMode, setCustomOptionMode] = useState({});
  const [missing, setMissing] = useState({});
  const [hasAgreed, setHasAgreed] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [authHintStep, setAuthHintStep] = useState('');
  // Реєстрація чи вхід, що вже йде: другий дотик не мусить заводити другий запит.
  const [authSubmitting, setAuthSubmitting] = useState(false);
  // Кандидатка ввела пошту, що вже має акаунт, але інший пароль — попап
  // «така анкета вже є» (`candidateExistingDialog`).
  const [candidateExistingEmail, setCandidateExistingEmail] = useState('');
  // Ролі анкети, основна — остання. Порожньо — анкета ще не прочитана,
  // і роль бере `state.userRole`.
  const [profileRoles, setProfileRoles] = useState(() => cachedProfileView?.roles || []);
  const [programTerms, setProgramTerms] = useState(null);
  // Роль, дані якої людина просить очистити, — поки відкрите підтвердження.
  const [clearRoleTarget, setClearRoleTarget] = useState('');
  // Самовидалення: '' — питаємо; 'pending' — сервер стирає; решта — причина
  // відмови словом (`classifyAccountDeletionError`).
  const [accountDeletion, setAccountDeletion] = useState('');
  // Причина видалення (`AccountDeletionReason`): ref, а не стан — набір у полі
  // не мусить перемальовувати сторінку й модалку разом з нею.
  const accountDeletionReasonRef = useRef({ reason: '', reasonText: '' });
  // 21.12: відповідь на «Чому ви йдете?» обовʼязкова (є «Не хочу вказувати»),
  // тож кнопка видалення чекає вибору. Стан — лише «обрано / ні»: текст і код
  // лишаються в ref, і набір у полі сторінку не перемальовує.
  const [accountDeletionReasonChosen, setAccountDeletionReasonChosen] = useState(false);
  // Роль, на яку людина щойно натиснула в «Хто ви», — до її рішення в модалці.
  const [roleChangeTarget, setRoleChangeTarget] = useState('');
  // «Хто ви» розгорнуте — п'ять чипів ролей замість рядка з поточною роллю.
  const [rolePickerOpen, setRolePickerOpen] = useState(() => Boolean(location.state?.openRolePicker));
  // Роль, яку запропонувала картка наміру в пошуку стрічки («Хочу стати
  // сурогатною мамою» → `state.suggestedRole`).
  const suggestedRole = location.state?.openRolePicker ? String(location.state?.suggestedRole || '') : '';
  const roleCardRef = useRef(null);
  // Прийшли з пошуку по «Хочу стати…» — вибір ролі мусить бути перед очима,
  // а не під шапкою з фото.
  useEffect(() => {
    if (!location.state?.openRolePicker) return;
    roleCardRef.current?.scrollIntoView?.({ block: 'center', behavior: scrollBehavior() });
  }, [location.state]);
  // Скільки живих посилань на анкету (`MyProfileShare`) — для рядка стану в
  // «Публікації»: анкета без стрічки, але з посиланням, не «невидима».
  const [shareCount, setShareCount] = useState(0);
  const [hideFailed, setHideFailed] = useState(false);
  const sectionRefs = useRef({});
  const pageRef = useRef(null);
  const publishDockRef = useRef(null);
  const statusBadgeRef = useRef(null);
  const tabsRef = useRef(null);
  const stickyProgressRef = useRef(null);
  const tabRefs = useRef({});
  const programmaticScrollTopRef = useRef(null);
  const programmaticScrollTimeoutRef = useRef(null);
  const scrollFrameRef = useRef(null);
  const latestFetchUidRef = useRef('');
  // Анкета з кеша вже на екрані — і вже за цим uid: інакше перший сигнал входу
  // прочитав би її як «чужий стан» і стер.
  const activeAuthUidRef = useRef(cachedProfileView?.uid || '');
  const cachedProfileUidRef = useRef(cachedProfileView?.uid || '');
  const authSessionGenerationRef = useRef(0);
  const saveQueueRef = useRef(Promise.resolve());
  // `saveState` оголошено нижче за завантаження анкети, а дописати незбережені
  // правки (`utils/myProfilePendingEdits`) треба саме з завантаження — тож
  // воно кличе його через цей ref.
  const saveStateRef = useRef(null);
  const stateRef = useRef(state);
  // Анкета так, як вона лежить у базі після останнього запису: з нею
  // `makeUploadedInfo` звіряє наступне збереження. Доти перед кожним
  // збереженням читався документ Firestore — а замінити його вузлами означало б
  // пʼять читань RTDB на кожен blur. Читання одне — на відкритті.
  const persistedProfileRef = useRef({ uid: '', data: null });
  // Блок «Поділитися анкетою»: після кожного вдалого збереження він оновлює
  // знімки за посиланнями (`profileSaved`), інакше гість бачив би стару анкету.
  const shareBlockRef = useRef(null);
  const getShareProfile = useCallback(() => stateRef.current, []);
  const [profilePhotoSource, setProfilePhotoSource] = useState(null);
  const updatePhotoState = useCallback(updater => {
    setState(prevState => {
      const nextState = updater(prevState);
      stateRef.current = nextState;
      return nextState;
    });
  }, [setState]);
  const keepPhotoCache = useCallback((uid, patch) => {
    if (!uid || auth.currentUser?.uid !== uid) return;
    if (persistedProfileRef.current.uid === uid) {
      persistedProfileRef.current.data = { ...persistedProfileRef.current.data, ...patch };
    }
    patchMyProfileCache(uid, patch);
  }, []);
  const handleSavedPhotos = useCallback((uid, patch) => {
    if (auth.currentUser?.uid !== uid) return;
    keepPhotoCache(uid, patch);
    shareBlockRef.current?.profileSaved({ onlyIfLoaded: true });
  }, [keepPhotoCache]);
  // Незбережені правки — теж «відредаговане»: свіжа анкета з бази не мусить
  // їх перебити (`mergeLoadedProfileData`).
  const editedFieldsRef = useRef(new Set(Object.keys(readPendingProfileEdits(cachedProfileView?.uid).fields)));
  const authHintTimersRef = useRef([]);
  // Анкета ще їде з бази. Поки цього стану не було, сторінка малювала порожню
  // форму: «Заповнено 0 з 10 · 0%», «бракує полів: 10», статус «Не
  // опублікована» — і лише за мить справжні дані. Людина, що повернулась до
  // своєї анкети, бачила її стертою, а опублікована — неопублікованою.
  // Анкета з памʼяті пристрою цього очікування не потребує: вона справжня,
  // лише, можливо, трохи старша за базу.
  const [profileLoading, setProfileLoading] = useState(() => !isAdminEditor && Boolean(auth.currentUser) && !cachedProfileView);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const resetAuthenticatedProfileState = useCallback(() => {
    authSessionGenerationRef.current += 1;
    latestFetchUidRef.current = '';
    activeAuthUidRef.current = '';
    cachedProfileUidRef.current = '';
    saveQueueRef.current = Promise.resolve();
    persistedProfileRef.current = { uid: '', data: null };
    editedFieldsRef.current = new Set();
    stateRef.current = {};
    setState({});
    setUserId('');
    setProfilePhotoSource(null);
    setMissing({});
    setHasAgreed(false);
  }, [setState]);

  const restoreLocalDraft = useCallback(() => {
    if (isAdminEditor || userId || stateRef.current.userId) return;

    const localDraft = readMyProfileDraft();
    if (!localDraft) return;

    setState(prevState => {
      if (prevState.userId) return prevState;
      const nextState = { ...prevState, ...localDraft, password: prevState.password || '' };
      stateRef.current = nextState;
      return nextState;
    });
  }, [isAdminEditor, setState, userId]);

  useEffect(() => {
    restoreLocalDraft();
  }, [restoreLocalDraft]);

  useEffect(() => {
    window.addEventListener('focus', restoreLocalDraft);
    window.addEventListener('pageshow', restoreLocalDraft);

    return () => {
      window.removeEventListener('focus', restoreLocalDraft);
      window.removeEventListener('pageshow', restoreLocalDraft);
    };
  }, [restoreLocalDraft]);

  useEffect(() => {
    if (isAdminEditor || userId || state.userId) return;

    localStorage.setItem(MY_PROFILE_DRAFT_STORAGE_KEY, JSON.stringify(buildMyProfileDraft(state)));
  }, [isAdminEditor, state, userId]);

  useEffect(() => () => {
    authHintTimersRef.current.forEach(timerId => window.clearTimeout(timerId));
    if (programmaticScrollTimeoutRef.current) {
      window.clearTimeout(programmaticScrollTimeoutRef.current);
    }
    if (scrollFrameRef.current) {
      window.cancelAnimationFrame(scrollFrameRef.current);
    }
  }, []);

  const mergeLoadedProfileData = useCallback((loadedData, uid) => {
    const pendingFields = pendingFieldsForView(uid);
    Object.keys(pendingFields).forEach(name => editedFieldsRef.current.add(name));
    setState(prevState => {
      const protectedFields = editedFieldsRef.current;
      const nextState = { userRole: 'ed', ...loadedData, ...pendingFields, userId: uid };

      protectedFields.forEach(fieldName => {
        if (Object.prototype.hasOwnProperty.call(prevState, fieldName)) {
          nextState[fieldName] = prevState[fieldName];
        }
      });

      stateRef.current = nextState;
      return nextState;
    });
  }, [setState]);

  const loadAuthenticatedProfile = useCallback(async (uid, shouldApply = () => true) => {
    latestFetchUidRef.current = uid;
    setUserId(uid);
    // Анкета з кеша вже на екрані — свіже ляже поверх неї без заставки.
    const showsCachedProfile = cachedProfileUidRef.current === uid;
    if (!showsCachedProfile) setProfileLoading(true);

    try {
      // Анкета — з вузлів RTDB, тією самою воронкою, що й для всіх
      // (`readProfileFromNodes` усередині `fetchUserById`). Вхід ділить
      // це читання, а `Photos` окремо звіряє галерею зі Storage.
      const nodesProfile = await fetchUserById(uid, { includePhotos: false });
      const existingData = Object.fromEntries(Object.entries(nodesProfile || {})
        .filter(([key]) => !key.startsWith('__')));

      if (!shouldApply() || latestFetchUidRef.current !== uid) {
        return false;
      }
      // `fetchUserById` ковтає збій мережі й віддає `null` — так само, як про
      // анкету, якої немає. Порожнеча поверх показаної з кеша анкети стерла б
      // її з екрана через самий лише збій, тож тоді лишається показане.
      if (!nodesProfile && showsCachedProfile) {
        setProfilePhotoSource({ uid, profile: null });
        setProfileLoading(false);
        return true;
      }
      persistedProfileRef.current = { uid, data: existingData };
      const cachedPhotos = readMyProfileCache(uid)?.photos;
      const photosFromCache = !nodesProfile?.__photosHydrated && cachedPhotos?.length
        && (!existingData.photos?.length || existingData.photos[0] === cachedPhotos[0]);
      const displayedData = photosFromCache ? { ...existingData, photos: cachedPhotos } : existingData;
      if (nodesProfile) writeMyProfileCache(uid, displayedData);

      const { loadedProfile, roles } = buildMyProfileView(displayedData);
      setProfileRoles(roles);
      mergeLoadedProfileData(loadedProfile, uid);
      setProfilePhotoSource({
        uid,
        // Окреме джерело: кеш і аватар картки можна показати під час
        // очікування, але успішний лістинг мусить прибрати застарілий знімок.
        profile: nodesProfile ? { ...existingData, photos: nodesProfile.__photosHydrated ? existingData.photos : undefined } : null,
      });
      setProfileLoading(false);
      // Правки, які минула вкладка не встигла записати (без звʼязку чи
      // закрита посеред запису), дописує той самий `saveState` — тепер, коли
      // база порівняння свіжа. Лише після справжнього читання: на збої
      // мережі (`nodesProfile === null`) запис однаково не дійде.
      const pending = readPendingProfileEdits(uid);
      if (nodesProfile && Object.keys(pending.fields).length) {
        saveStateRef.current?.(
          { userRole: 'ed', ...loadedProfile, ...pending.fields, userId: uid },
          { directFields: pending.directFields, searchIdFields: pending.searchIdFields },
        )?.catch?.(error => console.warn('Replaying pending MyProfile edits failed.', error));
      }
      return true;
    } catch (error) {
      console.warn('Failed to load MyProfile profile data.', error);
      if (!shouldApply() || latestFetchUidRef.current !== uid) {
        return false;
      }
      setUserId('');
      restoreLocalDraft();
      setProfileLoading(false);
      return false;
    }
  }, [mergeLoadedProfileData, restoreLocalDraft]);

  // Країна, область, місто й зріст приводяться до канонічного вигляду саме
  // тут, на blur, а не під час набору: «Кие» — це ще не «Київ». Інакше в базу
  // йшло, як набрали, — «Украина», «Днепропетровская», зріст у футах, — і
  // стрічка потім показувала це як є (`utils/profileNormalization`).
  // Дату пологів поле вже розібрало саме (`LastDeliveryField`) і віддає в
  // точності, яку дала людина (`2019-05-12`, `2019-05`, `2019`); стара маска
  // `formatDate` перекрутила б «2019-05» на «20.19.05».
  const normalizeFieldValue = (name, value, field) => (
    name === 'phone'
      ? normalizePhoneFieldValue(value)
      : name === 'lastDelivery'
        ? String(value ?? '').trim()
        : normalizeProfileFieldInput(name, inputUpdateValue(value, field))
  );

  const updateFieldValue = (name, value, field) => {
    // Keep a phone number exactly as entered until blur so incomplete prefixes
    // such as `00` are not rewritten before the user can finish typing them.
    const updatedValue = name === 'phone' ? value : inputUpdateValue(value, field);
    editedFieldsRef.current.add(name);
    setMissing(prev => ({ ...prev, [name]: false }));

    setState(prevState => {
      const nextState = {
        ...prevState,
        [name]: updatedValue,
      };

      stateRef.current = nextState;
      return nextState;
    });
  };

  const saveFieldValue = (name, value, field) => {
    // Кілька номерів в одному полі телефону — масив (`normalizePhoneFieldValue`):
    // пишуться всі, а поле показує поточний, як і після перезавантаження.
    const updatedValue = normalizeFieldValue(name, value, field);
    if (adminProfileState && updatedValue === normalizeFieldValue(name, normalizeMyProfileData(adminProfileState)[name] ?? '', field)) return;
    editedFieldsRef.current.add(name);
    // Спершу на пристрій: без звʼязку запис висить у памʼяті вкладки, і
    // закрита вкладка губила б правку (`utils/myProfilePendingEdits`).
    if (!isAdminEditor) rememberPendingProfileEdit(userId || stateRef.current.userId, name, updatedValue, { searchId: isSearchIdIndexedField(name) });
    setMissing(prev => ({ ...prev, [name]: false }));

    // У гостя бази ще немає: єдине сховище — чернетка, а в неї лягає показане.
    // Тож у полі лишаються всі номери, а масивом їх робить реєстрація
    // (`buildAuthProfilePayload`, `cleanCandidateDraft`).
    const isGuest = !isAdminEditor && !userId && !stateRef.current.userId;
    const severalPhones = name === 'phone' && Array.isArray(updatedValue);
    const shownValue = isGuest && severalPhones ? splitPhoneNumbers(value).join(', ') : getCurrentValue(updatedValue);
    const shownState = { ...stateRef.current, [name]: shownValue };
    const nextState = { ...shownState, [name]: updatedValue };

    stateRef.current = shownState;
    setState(shownState);
    if (severalPhones && !isGuest) {
      toast.success(uiText('Збережено кілька номерів. Основний — +{phone}', language, { phone: getCurrentValue(updatedValue) }));
    }
    // Індексується кожне поле, яке в `searchId` взагалі живе, а не сам лише
    // телефон. Умова була саме про телефон — і анкета з прізвищем, поштою чи
    // телеграмом, набраними тут, за ними не знаходилась: поза цією гілкою
    // `syncUserSearchIdIndex` з «Мого профілю» не викликається ніде, а
    // `updateDataInRealtimeDB` індексу не чіпає взагалі.
    if (isAdminEditor) {
      return adminProfile.onCommit(Array.isArray(updatedValue)
        ? { ...nextState, [name]: mergePhoneVersions(adminProfileState?.[name], updatedValue) }
        : nextState, name);
    }
    triggerAutosave(nextState, { searchIdFields: isSearchIdIndexedField(name) ? [name] : [] });
  };

  const clearFieldValue = (name, field) => {
    saveFieldValue(name, '', field);
  };

  const normalizedRole = isAdminEditor
    ? resolveViewerCurrentRole(state.userRole || state.role)
    : String(state.userRole || state.role || '').trim().toLowerCase();
  const selectedRole = MY_PROFILE_ROLE_OPTIONS.some(option => option.value === normalizedRole)
    ? normalizedRole
    : 'ed';
  // Остання роль — основна: під нею людина гортає стрічку. Решта вибраних
  // ролей додають свої блоки анкети без окремого поняття «другої анкети».
  const rolesList = useMemo(() => {
    const source = isAdminEditor
      ? resolveMyProfileRoles({ cardRole: adminProfileState?.role, storedRole: adminProfileState?.userRole, hiddenRoles: adminProfileState?.hiddenRoles })
      : profileRoles;
    const list = source.filter(role => role !== selectedRole);
    return [...list, selectedRole];
  }, [adminProfileState?.hiddenRoles, adminProfileState?.role, adminProfileState?.userRole, isAdminEditor, profileRoles, selectedRole]);
  const personRole = rolesList.find(role => PERSON_ROLES.includes(role)) || '';
  const organisationRole = rolesList.find(role => ORGANISATION_ROLES.includes(role)) || '';
  // Програми веде не лише організація: батьки так само пропонують донорці чи
  // СМ свою програму — суму, вимоги, покриття. Вузол програм один на картку
  // (`multiData/programs/{uid}`), тож і роль, якій належить редактор, одна —
  // організація, якщо вона є, інакше батьки (`resolveProgramsOwnerRole` —
  // той самий вибір робить стрічка й картка).
  const programsRole = resolveProgramsOwnerRole(rolesList);
  const isDonorRole = Boolean(personRole) || !normalizedRole || ['donor', 'до'].includes(normalizedRole);
  // СМ без донорської анкети — скорочений набір (`SURROGATE_HIDDEN_FIELDS`).
  const surrogateOnly = rolesList.includes('sm') && !rolesList.includes('ed');
  // Донорка без анкети СМ не відповідає на питання до СМ (`DONOR_HIDDEN_FIELDS`).
  const donorOnly = rolesList.includes('ed') && !rolesList.includes('sm');
  // Лише батьки — побажання переїжджають у «Кого шукаєте», прізвища не питають.
  const parentOnly = rolesList.length === 1 && rolesList[0] === 'ip';
  // Що публікацію не тримає для цього читача (`listRequiredSectionFields`).
  const optionalProfileFields = parentOnly
    ? PARENT_ONLY_OPTIONAL_FIELDS
    : rolesList.length && rolesList.every(role => ORGANISATION_ROLES.includes(role))
      ? ORGANISATION_ONLY_OPTIONAL_FIELDS
      : OPTIONAL_PROFILE_FIELDS;
  // Заголовки спільних розділів говорять мовою анкети, якій ці поля належать:
  // у донорки, яка ще й агентка, «Особисті дані» — її, а не агенції.
  //
  // Те саме з батьками, які ще й агенція: імʼя в «Особистих даних» — людини.
  const sectionTitleRole = personRole
    || (organisationRole && rolesList.find(role => !ORGANISATION_ROLES.includes(role)))
    || selectedRole;
  // Людина й організація в одній анкеті — тоді імʼя й прізвище належать
  // людині, а в організації своє поле назви (`agencyName`).
  const hasMixedRoles = Boolean(organisationRole) && rolesList.some(role => !ORGANISATION_ROLES.includes(role));
  // «Лише організація» — жодної іншої ролі, зокрема батьків: батькам ці поля
  // пропонуються, і анкета «агенція + батьки» мусить їх лишити.
  const organisationOnly = Boolean(organisationRole) && !hasMixedRoles;
  // Поле, яке хоч раз показали заповненим, лишається на місці до кінця
  // сесії: інакше стерте до останньої літери поле зникало б з-під фокуса,
  // а без blur стирання не записується — і старе значення поверталось би
  // після перезавантаження.
  const shownSkippedFieldsRef = useRef(new Set());
  const keepSkippedField = name => {
    if (shownSkippedFieldsRef.current.has(name)) return true;
    if (String(getCurrentValue(state[name]) ?? '').trim() === '') return false;
    shownSkippedFieldsRef.current.add(name);
    return true;
  };
  // Поле соцмережі, яке людина щойно відкрила чіпом «Додайте ще» — у нього
  // одразу ставиться курсор (`renderSocialFields`).
  const [revealedField, setRevealedField] = useState('');
  const revealField = name => {
    shownSkippedFieldsRef.current.add(name);
    setRevealedField(name);
  };
  useEffect(() => {
    if (!revealedField || typeof document === 'undefined') return;
    document.querySelector(`[data-profile-field="${revealedField}"] input`)?.focus();
  }, [revealedField]);
  // «Де програма» батьків — лише записане (`buildParentRoleSections`).
  const showParentProgramLocation = rolesList.includes('ip') && keepSkippedField('programLocation');
  const hiddenRoles = useMemo(() => parseHiddenRoles(state.hiddenRoles), [state.hiddenRoles]);
  // Анкету, якій належать програми, сховано — тоді писач програм не ставить у
  // картку їхньої версії (`advertise: false`): програми зберігаються, але під
  // іншою, видимою роллю картки не показуються. Через ref — бо дописування з
  // минулого разу стартує в ефекті, а не з рендера.
  const programsAdvertiseRef = useRef(true);
  programsAdvertiseRef.current = !isProgramsOwnerRoleHidden(rolesList, hiddenRoles);

  /**
   * Змінити роль анкети.
   *
   * Роль — не звичайне поле форми: від неї залежить, які поля анкета взагалі
   * показує, і живе вона в картці стрічки, а не в тілі анкети. Тому вона й
   * зберігається окремим шляхом (`updateProfileRole`), який пише обидва
   * написання (`userRole` і `role`) і пересуває анкету в бакеті фільтра.
   * Автозбереження форми цього не вміє: воно лише додало б нове значення до
   * старого, і анкета лишилась би ще й у попередній ролі.
   */
  const writeProfileRoles = useCallback(async (roles, primaryRole) => {
    const targetUserId = userId || stateRef.current?.userId;
    editedFieldsRef.current.add('userRole');
    setProfileRoles(roles);
    setState(prevState => {
      const nextState = { ...prevState, userRole: primaryRole, role: primaryRole };
      stateRef.current = nextState;
      return nextState;
    });

    // Поки анкети ще немає в базі (реєстрацію не підтвердили), роль лишається в
    // чернетці — вона поїде разом з анкетою при першому збереженні.
    if (!targetUserId) return;

    try {
      await updateProfileRole(targetUserId, roles);
      // Роль пишеться повз `saveState`, тож і памʼять пристрою — окремо:
      // інакше наступне відкриття на мить показало б попередню роль.
      const storedRole = roles.length === 1 ? roles[0] : roles;
      patchMyProfileCache(targetUserId, { role: storedRole, userRole: storedRole });
    } catch (error) {
      console.warn('Failed to change profile role.', error);
      toast.error(uiText('Не вдалося змінити роль — спробуйте ще раз', language));
    }
  }, [language, setState, userId]);

  const toggleUserRole = useCallback(async nextRole => {
    const role = String(nextRole || '').trim().toLowerCase();
    if (!role) return;
    const selected = rolesList.includes(role);
    if (selected && rolesList.length === 1) return;
    const roles = selected ? rolesList.filter(item => item !== role) : [role, ...rolesList];
    const primaryRole = roles.includes(selectedRole) ? selectedRole : roles[roles.length - 1];
    // Знята роль не лишається серед схованих.
    const stillHidden = hiddenRoles.filter(item => roles.includes(item));
    if (stillHidden.length !== hiddenRoles.length) {
      const previousState = stateRef.current;
      const nextState = { ...previousState, hiddenRoles: stillHidden.join(',') };
      stateRef.current = nextState;
      setState(nextState);
      try {
        await saveState(nextState, { directFields: ['hiddenRoles'] });
      } catch (error) {
        console.warn('Failed to clean up the hidden profile role.', error);
        if (stateRef.current === nextState) {
          stateRef.current = previousState;
          setState(previousState);
        }
        toast.error(uiText('Не вдалося змінити роль — спробуйте ще раз', language));
        return;
      }
    }
    await writeProfileRoles(roles, primaryRole);
  }, [hiddenRoles, language, rolesList, selectedRole, writeProfileRoles]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * «Хто ви» — це зміна ролі або друга анкета, і людина обирає, що саме.
   *
   * Чіпи ролей — набір: дотик до іншої ролі не замінював її, а мовчки
   * додавав другу анкету. Донорка, яка натиснула «Агенція», діставала поруч
   * розділи агенції й програм, «10 з 42» ставало «10 з 44», а стрічка
   * перемикалась на інших людей — і ніщо не казало, що сталося. Тепер нова
   * роль питає: замінити чи додати. Зняти зайву роль (коли їх кілька) — як і
   * було, одним дотиком: це явна дія над уже відміченим.
   */
  const requestUserRole = useCallback(nextRole => {
    const role = String(nextRole || '').trim().toLowerCase();
    if (!role) return;
    if (rolesList.includes(role)) {
      toggleUserRole(role);
      return;
    }
    setRoleChangeTarget(role);
    setShowInfoModal('roleChange');
  }, [rolesList, toggleUserRole]);

  const replaceUserRole = useCallback(async role => {
    setShowInfoModal(false);
    setRoleChangeTarget('');
    if (hiddenRoles.length) {
      const nextState = { ...stateRef.current, hiddenRoles: '' };
      stateRef.current = nextState;
      setState(nextState);
      try {
        await saveState(nextState, { directFields: ['hiddenRoles'] });
      } catch (error) {
        console.warn('Failed to clean up the hidden profile role.', error);
      }
    }
    await writeProfileRoles([role], role);
  }, [hiddenRoles.length, writeProfileRoles]); // eslint-disable-line react-hooks/exhaustive-deps

  const addUserRole = useCallback(async role => {
    setShowInfoModal(false);
    setRoleChangeTarget('');
    await toggleUserRole(role);
  }, [toggleUserRole]);

  const isProfileAccessConfirmed = Boolean(userId || state.userId);
  // Посилання для кандидаток (`/anketa`, `utils/candidateAnketa`): донорка чи
  // СМ заповнює анкету одразу, без форми входу, а акаунт створює крок
  // «Зберегти анкету» в кінці — пошта й пароль, і набране їде в анкету тим
  // самим `handleAuthConfirm`. Поки акаунта немає, нічого не пишеться й не
  // читається з бази: анкета живе в чернетці пристрою (`myProfileDraft`).
  // Агенціям, клінікам і батькам посилання не надсилають, тож вибір тут —
  // лише з двох ролей.
  const candidateGuest = candidate && !isProfileAccessConfirmed;
  const candidateRole = candidateGuest && CANDIDATE_ANKETA_ROLES.includes(normalizedRole) ? normalizedRole : '';
  const chooseCandidateRole = useCallback(role => {
    if (!CANDIDATE_ANKETA_ROLES.includes(role)) return;
    setMissing(prev => ({ ...prev, candidateRole: false }));
    // Чернетку пишемо одразу, а не ефектом після рендера: перша відповідь
    // Firebase («гостя немає») скидає стан і піднімає його з чернетки
    // (`resetAuthenticatedProfileState` → `restoreLocalDraft`), і роль з
    // адреси, обрана до неї, інакше губилась.
    try {
      const draft = JSON.parse(localStorage.getItem(MY_PROFILE_DRAFT_STORAGE_KEY) || '{}') || {};
      localStorage.setItem(MY_PROFILE_DRAFT_STORAGE_KEY, JSON.stringify({ ...draft, userRole: role, role }));
    } catch (error) {
      // Без сховища роль однаково лягає в стан сторінки.
    }
    void writeProfileRoles([role], role);
  }, [writeProfileRoles]);

  /*
   * Анкета, відкрита лише вподобаним, на кожному відкритті «Мого профілю»
   * дописує обернений перелік для всіх поточних вподобань. Писачі реакцій
   * роблять це самі, але запис, що відлетів (правила ще не викочені, інший
   * пристрій без мережі), інакше лишився б дірою назавжди: агенцію вподобали,
   * а знайти анкету їй нема за чим. Заразом це й число для підпису. Раз на
   * акаунт за відкриття сторінки.
   */
  const ownLikedAudienceUid = userId || state.userId || '';
  const ownProfileSharedWithLiked = isLikedAudienceProfile(state) && state.publish !== true;
  useEffect(() => {
    if (isAdminEditor || !ownLikedAudienceUid || !ownProfileSharedWithLiked) return;
    if (auth.currentUser?.uid !== ownLikedAudienceUid) return;
    if (likedAudienceReconciledForRef.current === ownLikedAudienceUid) return;
    likedAudienceReconciledForRef.current = ownLikedAudienceUid;
    let cancelled = false;
    setOwnLikedAudienceEntries(ownLikedAudienceUid, true).then(result => {
      if (!cancelled && result.ok) setLikedAudienceCount(result.count);
    });
    return () => { cancelled = true; };
  }, [isAdminEditor, ownLikedAudienceUid, ownProfileSharedWithLiked]);

  const sections = useMemo(() => baseSections.map(section => {
    if (section.key !== 'personal' || !isProfileAccessConfirmed || section.fields.includes('email')) {
      return section;
    }

    const fields = [...section.fields];
    // Пошта — одразу перед телефоном: контакти стоять поруч, а не між
    // прізвищем і по батькові.
    fields.splice(fields.indexOf('phone'), 0, 'email');
    return { ...section, fields };
  }), [isProfileAccessConfirmed]);
  // Назву розділу бере роль (`resolveMyProfileSectionTitle`): агенція бачить
  // «Агенція» й «Про агенцію», а не «Особисті дані» й «Спосіб життя».
  // Агенція й клініка мають ще розділ програм, а біологічні батьки — «кого
  // шукаєте». Розділ основної ролі стоїть одразу після «Особистих даних», бо
  // саме за ним її й знаходять у стрічці; розділ другої ролі — окремою
  // анкетою під першою (`anketaRole`). Малює їх не `renderField`, а свій
  // компонент (`custom`): програма — це запис із десятком полів, а не одне
  // поле форми.
  //
  // «Послуги й досвід» тут був і пішов: його не заповнював ніхто, а сайт з
  // нього переїхав у «Соцмережі».
  //
  // Коли ролей дві й одна з них — агенція чи клініка, «Імʼя» й «Прізвище»
  // належать людині, а назва організації стоїть першою в її власній анкеті
  // (`agencyName`). Доти обидві анкети писали в те саме `name`, і назва
  // агенції затирала імʼя донорки — або навпаки.
  const roleSectionsFor = useCallback(role => {
    if (ORGANISATION_ROLES.includes(role)) {
      const programs = { key: 'programs', title: '💶 Програми', fields: ['programs'], custom: 'programs' };
      if (!hasMixedRoles) return [programs];
      return [{ key: 'organisation', title: role === 'cl' ? '🏥 Клініка' : '🏢 Агенція', fields: ['agencyName'] }, programs];
    }
    if (role === 'ip') {
      return buildParentRoleSections({
        parentOnly,
        ownsPrograms: programsRole === 'ip',
        showProgramLocation: showParentProgramLocation,
      });
    }
    return [];
  }, [hasMixedRoles, parentOnly, programsRole, showParentProgramLocation]);
  const roleSections = useMemo(() => roleSectionsFor(selectedRole), [roleSectionsFor, selectedRole]);
  const additionalRoleSections = useMemo(() => {
    const used = new Set(roleSections.map(section => section.key));
    return rolesList.filter(role => role !== selectedRole).flatMap(role => {
      const unique = roleSectionsFor(role).filter(section => !used.has(section.key));
      unique.forEach(section => used.add(section.key));
      return unique.map((section, index) => (index === 0 ? { ...section, anketaRole: role } : section));
    });
  }, [roleSections, roleSectionsFor, rolesList, selectedRole]);
  const visibleSections = useMemo(() => {
    const base = sections
      .map(section => ({
        ...section,
        title: resolveMyProfileSectionTitle(section.key, sectionTitleRole, section.title),
        fields: section.fields
          .filter(name => isDonorRole || visibleNonDonorFields.has(name))
          // Донорці й СМ ці мережі не потрібні: їх шукають за телефоном,
          // Telegram, Instagram і TikTok. Лишаються вони агенції й клініці.
          .filter(name => !personRole || organisationRole || !PERSON_HIDDEN_SOCIAL_FIELDS.has(name))
          .filter(name => organisationRole || !ORGANISATION_ONLY_FIELDS.has(name))
          .filter(name => !organisationOnly || !ORGANISATION_SKIPPED_FIELDS.has(name) || keepSkippedField(name))
          .filter(name => !surrogateOnly || !SURROGATE_HIDDEN_FIELDS.has(name))
          .filter(name => !donorOnly || !DONOR_HIDDEN_FIELDS.has(name))
          .filter(name => !parentOnly || !PARENT_ONLY_HIDDEN_FIELDS.has(name))
          // «Згода чоловіка» — лише СМ і лише заміжній: незаміжню чи ще без
          // відповіді про шлюб це питання не стосується. Записане з анкети не
          // стирається — лише перестає питатись.
          .filter(name => name !== 'spouseConsent' || (rolesList.includes('sm') && isMarriedAnswer(state.maritalStatus) === true))
          .filter(name => !parentOnly || !PARENT_ONLY_SKIPPED_FIELDS.has(name) || keepSkippedField(name))
          // Побажання батьків стоять у «Кого шукаєте» (`extraFields`).
          .filter(name => !parentOnly || name !== 'moreInfo_main'),
      }))
      .filter(section => section.fields.length > 0);
    const personalIndex = base.findIndex(section => section.key === 'personal');
    if (rolesList.length < 2) {
      return [
        ...base.slice(0, personalIndex + 1),
        ...roleSections,
        ...base.slice(personalIndex + 1),
        ...additionalRoleSections,
      ];
    }
    // Ролей дві й більше — і анкет стільки ж, одна під одною. Спершу спільне
    // (особисті дані й соцмережі — людина одна), далі анкета кожної ролі під
    // власним заголовком (`anketaRole`), основна роль першою. Досі розділи
    // основної ролі стояли одразу після «Особистих даних», а другої — в самому
    // кінці без підпису, тож програми агенції опинялись між особистими
    // даними донорки і її медичною інформацією.
    const shared = base.filter(section => SHARED_SECTION_KEYS.has(section.key));
    const personSections = base.filter(section => !SHARED_SECTION_KEYS.has(section.key));
    let personAssigned = false;
    const usedRoleSectionKeys = new Set();
    const blocks = [selectedRole, ...rolesList.filter(role => role !== selectedRole)].flatMap(role => {
      let roleBlock = roleSectionsFor(role).filter(section => {
        if (usedRoleSectionKeys.has(section.key)) return false;
        usedRoleSectionKeys.add(section.key);
        return true;
      });
      if (PERSON_ROLES.includes(role) && !personAssigned) {
        personAssigned = true;
        roleBlock = personSections;
      }
      // `ownerRole` — на кожному розділі анкети, а не лише на першому
      // (`anketaRole` малює заголовок): «Очистити дані ролі» бере поля саме
      // цієї анкети, і спільний «Про себе» (`rest`) їй не належить.
      return roleBlock.map((section, index) => (
        index === 0 ? { ...section, anketaRole: role, ownerRole: role } : { ...section, ownerRole: role }
      ));
    });
    // Без жодної ролі донорки чи СМ «Про себе» — спільне, а не чиясь анкета.
    const rest = personAssigned ? [] : personSections;
    return [...shared, ...blocks, ...rest];
  }, [additionalRoleSections, isDonorRole, organisationRole, parentOnly, personRole, roleSections, roleSectionsFor, rolesList, sectionTitleRole, sections, selectedRole, state, surrogateOnly, donorOnly, organisationOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const programRates = useProgramRates(Boolean(programsRole));
  const [programDisplayCurrency, setProgramDisplayCurrency] = useProgramDisplayCurrency();

  // Програми — не поле анкети: вони лежать у `multiData/programs/{uid}`, і
  // «Мій профіль» бере їх так само, як стрічка, — спершу з браузера.
  const programsVersion = useProgramsVersion();
  const programsOwnerId = adminProfile?.isDraft ? '' : userId || state.userId || '';
  const ownProgramsEntry = useMemo(
    () => (programsOwnerId ? peekOwnPrograms(programsOwnerId) : null),
    [programsOwnerId, programsVersion], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [adminPrograms, setAdminPrograms] = useState(null);
  const [adminProgramsError, setAdminProgramsError] = useState(false);
  const ownPrograms = isAdminEditor ? adminPrograms : ownProgramsEntry?.items || null;
  const ownVisiblePrograms = useMemo(() => listPrograms(ownPrograms), [ownPrograms]);
  const ownProgramsCount = useMemo(() => listPrograms(ownPrograms, { includeHidden: true }).length, [ownPrograms]);

  useEffect(() => {
    if (!programsOwnerId || !programsRole) return undefined;
    let cancelled = false;
    (async () => {
      if (isAdminEditor) {
        try {
          const loaded = await readProgramsFromDb(programsOwnerId);
          if (!cancelled) setAdminPrograms(loaded?.items || stateRef.current.programs || {});
        } catch {
          if (!cancelled) setAdminProgramsError(true);
        }
        return;
      }
      // Не збережене минулого разу (відмова бази, закрита вкладка) —
      // спершу дописується, і лише тоді база може щось перебити.
      await retryPendingPrograms(programsOwnerId, { advertise: programsAdvertiseRef.current }).catch(error => {
        console.warn('[programs] програми з цього браузера досі не в базі', error);
      });
      const loaded = await loadOwnPrograms(programsOwnerId);
      if (cancelled) return;
      // Перша версія клала програми в анкету. Знайдені там переносяться в
      // окремий вузол — і з анкети знімаються лише після вдалого запису.
      const legacy = stateRef.current?.programs;
      if (!loaded && legacy && typeof legacy === 'object' && Object.keys(legacy).length) {
        try {
          await saveCardPrograms(programsOwnerId, legacy, { advertise: programsAdvertiseRef.current });
          if (!cancelled) saveRoleField('programs', null);
        } catch (error) {
          console.warn('[programs] не вдалося перенести програми з анкети', error);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [isAdminEditor, programsRole, programsOwnerId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!programsRole || programTerms) return;
    loadProgramTerms().then(setProgramTerms);
  }, [programsRole, programTerms]);

  // Підказки редакторові: звичайній агенції — лише назви, які вжили
  // щонайменше дві агенції, і без тестових; адмінові — усі, з хрестиком, яким
  // він прибирає пропозицію зі словника.
  const programTermSuggestions = useMemo(() => {
    if (!programTerms) return null;
    const usage = programTerms.usage || {};
    const pick = list => (isAdmin ? list || [] : (list || []).filter(label => isSuggestedProgramTerm(label, usage)));
    return {
      payment: pick(programTerms.payment),
      bonus: pick(programTerms.bonus),
      onDelete: isAdmin && !isAdminEditor
        ? label => {
          forgetProgramTerm(label)
            .then(() => {
              const key = String(label || '').trim().toLowerCase();
              const keep = list => (list || []).filter(item => String(item || '').trim().toLowerCase() !== key);
              setProgramTerms(previous => (previous ? { ...previous, payment: keep(previous.payment), bonus: keep(previous.bonus) } : previous));
            })
            .catch(error => {
              console.warn('[programs] пропозицію не прибрано', error);
              toast.error(uiText('Не вдалося прибрати пропозицію', language));
            });
        }
        : undefined,
    };
  }, [isAdmin, isAdminEditor, language, programTerms]);

  const onLegacyProgramsRemoved = adminProfile?.onLegacyProgramsRemoved;
  const saveOwnPrograms = useCallback(async record => {
    const targetUserId = userId || stateRef.current?.userId;
    if (!targetUserId) return;
    if (isAdminEditor) {
      if (!adminPrograms || !canGrantProfilePrivileges(auth.currentUser?.uid)) return false;
      const items = programsToRecord(record || {});
      const write = () => writeProgramsToDb(targetUserId, items, Date.now(), { advertise: programsAdvertiseRef.current });
      try {
        if (await migrateLegacyProfilePrograms(targetUserId, stateRef.current.programs, write)) {
          onLegacyProgramsRemoved?.(targetUserId);
        } else {
          await write();
        }
        setAdminPrograms(items);
        return true;
      } catch {
        toast.error(uiText('Не вдалося зберегти програми', language));
        return false;
      }
    }
    const list = listPrograms(record, { includeHidden: true });
    // Проміс каже редакторові, чи прийняла база запис («Збережено» чи «поки
    // лише в цьому браузері»).
    return saveCardPrograms(targetUserId, record || {}, { advertise: programsAdvertiseRef.current })
      .then(() => {
        // Словник назв — підказка іншим агенціям, а не частина запису: його
        // відмова не робить збережені програми незбереженими.
        // Виплат і доплат більше не два списки — дописане агенцією йде
        // підказкою доплати, звідки б воно не було записане.
        Promise.all([
          rememberProgramTerms('bonus', list.flatMap(program => listProgramBonuses(program).filter(item => /^(other|bonus)-/.test(item.key)).map(item => item.label))),
        ]).catch(error => console.warn('[programs] назви виплат не записались у словник', error));
        // «Збережено частково» тут уже немає: запис програм — один `update`
        // без урізаних повторів (правила викочує CI), тож він або ліг цілком,
        // або впав і йде в `catch`.
        return true;
      })
      .catch(error => {
        console.warn('[programs] програми не збереглись у базі', error);
        toast.error(uiText('Програми поки лише в цьому браузері — збережемо, коли база відповість', language), { id: 'programs-save-failed' });
        return false;
      });
  }, [adminPrograms, isAdminEditor, language, onLegacyProgramsRemoved, userId]);
  const firstSectionKey = visibleSections[0]?.key || 'personal';
  const navSections = useMemo(() => (isAdminEditor
    ? [
      ...visibleSections.filter(section => !adminProfile.isDraft || section.custom !== 'programs'),
      ...(adminProfile.isDraft ? [] : [{ key: 'publish', title: 'Публікація', isVirtual: true }]),
    ]
    : candidateGuest ? [
    // Вхід (Telegram, Google, пошта з паролем) — угорі, далі розділи анкети; фото й публікація
    // відкриваються після збереження (акаунта до нього немає).
    { key: 'auth', title: 'Вхід', fields: ['email', 'password', 'terms'], isVirtual: true },
    ...visibleSections,
  ] : [
    ...(!isProfileAccessConfirmed ? [{ key: 'auth', title: '🔐 Доступ до анкети', fields: ['email', 'password', 'terms'], isVirtual: true }] : []),
    { key: 'photo', title: '📷 Фото', fields: ['photos'], isVirtual: true },
    ...visibleSections,
    { key: 'publish', title: 'Публікація', isVirtual: true },
  ]), [adminProfile?.isDraft, candidateGuest, isAdminEditor, isProfileAccessConfirmed, visibleSections]);

  useEffect(() => {
    if (isAdminEditor) return undefined;
    let isMounted = true;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user?.uid) {
        localStorage.removeItem('isLoggedIn');
        localStorage.removeItem('ownerId');
        clearMyProfileCache();
        clearPendingProfileEdits();
        resetAuthenticatedProfileState();
        restoreLocalDraft();
        setProfileLoading(false);
        return;
      }

      const uid = user.uid;
      const hasLocalProfileState = Object.keys(stateRef.current || {}).length > 0;
      if (activeAuthUidRef.current !== uid && (activeAuthUidRef.current || hasLocalProfileState)) {
        resetAuthenticatedProfileState();
      }
      activeAuthUidRef.current = uid;
      await loadAuthenticatedProfile(uid, () => isMounted);
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [isAdminEditor, loadAuthenticatedProfile, resetAuthenticatedProfileState, restoreLocalDraft]);

  // Фото, завантажені до кешування в браузері, дістають його тут — раз на
  // пристрій (`ensureOwnAvatarCacheControl`), коли анкета вже на екрані.
  useEffect(() => {
    if (!userId || profileLoading) return;
    ensureOwnAvatarCacheControl(userId);
  }, [userId, profileLoading]);

  useEffect(() => {
    if (isAdminEditor) return undefined;
    const unsubscribe = onAuthStateChanged(auth, async user => {
      setIsEmailVerified(Boolean(user?.emailVerified));
    });
    return () => unsubscribe();
  }, [isAdminEditor]);

  useEffect(() => {
    if (state.areTermsConfirmed && !hasAgreed) {
      setHasAgreed(true);
    }
  }, [state.areTermsConfirmed, hasAgreed]);

  /**
   * «Видалити профіль» — крок людини (`utils/accountDeletion`): сервер видаляє
   * акаунт входу, ховає анкету (`feedDate: false`), гасить посилання й ставить
   * запис у чергу адміна, а саму картку й усі її звʼязки прибирає вже адмін
   * («Видалені акаунти» на `AddNewProfile`). Після успіху сесії немає:
   * Firebase-акаунт стерто, тож лишається вийти локально й показати вхід.
   * Автозбереження, що в дорозі, дочікуємо **до** виклику — інакше воно
   * повернуло б анкеті `feedDate` уже після того, як сервер її сховав.
   */
  const deleteOwnAccount = async () => {
    if (accountDeletion === 'pending') return;
    setAccountDeletion('pending');
    await saveQueueRef.current.catch(() => {});
    const result = await requestOwnAccountDeletion({ auth, language, ...accountDeletionReasonRef.current });
    if (result.status !== 'deleted') {
      setAccountDeletion(result.status);
      return;
    }
    localStorage.removeItem(MY_PROFILE_DRAFT_STORAGE_KEY);
    resetAuthenticatedProfileState();
    clearMyProfileCache();
    clearPendingProfileEdits();
    await signOut(auth).catch(() => {});
    localStorage.removeItem('isLoggedIn');
    localStorage.removeItem('ownerId');
    setShowInfoModal(false);
    setAccountDeletion('');
    toast.success(result.emailSent
      ? uiText('Профіль видалено. Підтвердження надіслали на вашу пошту.', language)
      : uiText('Профіль видалено.', language));
    navigate('/login');
  };

  // Сервер долив у цю анкету дані іншого акаунта: картка стрічки й індекс
  // перебудовуються з долитого, а сторінка перечитується — порівняння для
  // наступного збереження (`persistedProfileRef`) мусить бути з бази.
  const handleAccountMerged = async uid => {
    await refreshOwnProfileAfterMerge(uid).catch(error => {
      console.warn('[accounts] анкету після злиття не перебудовано', error);
    });
    window.setTimeout(() => window.location.reload(), 1500);
  };

  const handleExit = async () => {
    await saveQueueRef.current.catch(error => {
      console.warn('Failed to finish MyProfile autosave before logout.', error);
    });
    resetAuthenticatedProfileState();
    clearMyProfileCache();
    clearPendingProfileEdits();
    await signOut(auth);
    localStorage.removeItem('isLoggedIn');
    localStorage.removeItem('ownerId');
    navigate('/');
  };

  const dotsMenu = ({ close } = {}) => (
    <ProfileDotsMenu
      navigate={navigate}
      omitPrimaryDestinations
      isAdmin={isAdmin}
      access={access}
      isEmailVerified={isEmailVerified}
      showVerifyEmail
      isSessionActive={isProfileAccessConfirmed}
      onExit={handleExit}
      // «Видалити анкету» стоїть у меню всюди, де є анкета (`AddNewProfile`,
      // колись і старі екрани профілю), і саме тут його не передавали — тож
      // `ProfileDotsMenu` цілу секцію «Анкета» не малював. Видаляло його
      // спершу листом на пошту (`delProfile` в `InfoModal`): людина писала,
      // адмін стирав руками. Тепер це один дотик з підтвердженням
      // (`deleteAccount`, Cloud Function `deleteOwnAccount`), а лист лишився
      // запасом — без входу й коли функція не відповіла.
      onDeleteProfile={() => {
        setAccountDeletion('');
        accountDeletionReasonRef.current = { reason: '', reasonText: '' };
        setAccountDeletionReasonChosen(false);
        setShowInfoModal(isProfileAccessConfirmed ? 'deleteAccount' : 'delProfile');
      }}
      onSelect={close || (() => setShowInfoModal(false))}
      // «Очистити все» стояло кнопкою просто під «Опублікувати» — незворотна
      // дія поруч із головною, на відстані одного промаху пальцем. Тепер вона
      // тут, поруч із «Видалити анкету», і так само питає підтвердження.
      onClearProfile={isProfileAccessConfirmed ? () => { setClearRoleTarget(''); setShowInfoModal('delConfirm'); } : undefined}
      // Очистити дані однієї з ролей — та сама секція «Анкета», та сама
      // модалка. Біля «Опублікувати» цих червоних кнопок більше немає.
      clearRoleItems={isProfileAccessConfirmed && rolesList.length > 1 ? rolesList.map(role => ({
        key: role,
        label: uiText('Очистити дані: {role}', language, { role: uiText(MY_PROFILE_ROLE_OPTIONS.find(option => option.value === role)?.label || role, language) }),
        onClick: () => { setClearRoleTarget(role); setShowInfoModal('delConfirm'); },
      })) : undefined}
    />
  );

  // «⋮» стоїть у рядку спільної навігації праворуч від «Мій профіль», а не
  // окремою кнопкою в шапці анкети; дії меню (очистити, видалити) — ці самі.
  usePrimaryNavigationSlot({ renderMenu: dotsMenu, enabled: !isAdminEditor });

  const fieldsMap = useMemo(() => new Map([...pickerFields, ...MY_PROFILE_EXTRA_FIELDS].map(field => [field.name, field])), []);
  // Програми заповнені, коли вони є в сховищі, а не в анкеті.
  const isFieldFilled = useCallback(name => {
    // Заповненим розділ робить програма, яку побачать читачі, а не порожня
    // чернетка: інакше анкета публікувалась би без жодної видимої програми.
    if (name === 'programs') return ownVisiblePrograms.length > 0;
    const value = String(state[name] || '').trim();
    if (!value) return false;
    // Пологи бувають і очікуваними (вагітність), і з точністю до місяця чи
    // року — їх читає той самий розбір, що й поле.
    if (name === 'lastDelivery') return readDeliveryDate(value).ok;
    return !PAST_DATE_FIELDS.has(name) || !readPastDateIssue(value);
  }, [ownVisiblePrograms, state]);
  // Що в розділі тримає публікацію анкет `roles` — одне правило для галочки
  // розділу, лічильника й перевірки на кнопці.
  const listSectionPublishFields = useCallback((section, roles, profile) => {
    const personFields = listPersonPublishFields(roles, profile);
    return listRequiredSectionFields(section, { optional: optionalProfileFields })
      .filter(name => !personRole || !PERSON_ANKETA_FIELDS.has(name) || personFields.includes(name));
  }, [optionalProfileFields, personRole]);
  const sectionProgress = useMemo(() => visibleSections.reduce((acc, section) => {
    const filled = section.fields.filter(isFieldFilled).length;
    const total = section.fields.length;
    // «Готовий» розділ — той, де заповнено все обовʼязкове: соцмережі цілком
    // необовʼязкові, і сірі «4/5» казали, що розділ недороблений. Розділ без
    // жодного обовʼязкового поля готовий, щойно в ньому щось є.
    const required = listSectionPublishFields(section, rolesList, state);
    const complete = required.length
      ? required.every(isFieldFilled)
      : filled > 0;
    acc[section.key] = {
      filled,
      total,
      complete,
      progress: total > 0 ? Math.round((filled / total) * 100) : 0,
    };
    return acc;
  }, {}), [isFieldFilled, listSectionPublishFields, rolesList, state, visibleSections]);


  const getSectionEntries = useCallback(() => navSections
    .map(section => ({ key: section.key, node: sectionRefs.current[section.key] }))
    .filter(item => Boolean(item.node)), [navSections]);

  // Висота міряється щоразу, а не один раз: блок переноситься на два рядки
  // вкладок на вузькому екрані й міняє висоту разом із поворотом телефона.
  // Висоту липкої панелі знають і вкладені блоки (редактор програм ставить під
  // неї свій липкий перегляд і прокрутку до розділу) — через CSS-змінну.
  useEffect(() => {
    const node = stickyProgressRef.current;
    if (!node) return undefined;
    const measure = () => setStickyHeight(Math.round(node.getBoundingClientRect().height));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Над смугою прогресу на телефоні ще й липкий рядок навігації.
  const getStickyOffset = useCallback(() => {
    const progress = stickyProgressRef.current;
    if (!progress) return 0;
    return progress.getBoundingClientRect().height + (parseFloat(window.getComputedStyle(progress).top) || 0);
  }, []);

  const getSectionTargetTop = useCallback((sectionEl) => {
    const sectionTop = sectionEl.getBoundingClientRect().top + window.scrollY;
    return Math.max(0, Math.round(sectionTop - getStickyOffset() - SECTION_SCROLL_GAP));
  }, [getStickyOffset]);

  const getActiveSectionKeyByScroll = useCallback(() => {
    const entries = getSectionEntries();
    if (entries.length === 0) return '';

    const activationLine = window.scrollY + getStickyOffset() + SECTION_SCROLL_GAP + SCROLL_ACTIVE_SECTION_GAP;
    let activeKey = entries[0].key;

    entries.forEach(({ key, node }) => {
      const sectionTop = node.getBoundingClientRect().top + window.scrollY;
      if (sectionTop <= activationLine) {
        activeKey = key;
      }
    });

    return activeKey;
  }, [getSectionEntries, getStickyOffset]);

  const finishProgrammaticScroll = useCallback(() => {
    programmaticScrollTopRef.current = null;
    if (programmaticScrollTimeoutRef.current) {
      window.clearTimeout(programmaticScrollTimeoutRef.current);
      programmaticScrollTimeoutRef.current = null;
    }
  }, []);

  const scrollToTarget = useCallback((sectionKey, targetEl, focusEl) => {
    if (!targetEl) return;
    setActiveTab(sectionKey);
    finishProgrammaticScroll();
    const maxTop = document.documentElement.scrollHeight - window.innerHeight;
    programmaticScrollTopRef.current = Math.min(getSectionTargetTop(targetEl), Math.max(0, maxTop));
    focusEl?.focus({ preventScroll: true });
    window.scrollTo({ top: programmaticScrollTopRef.current, behavior: scrollBehavior() });
    programmaticScrollTimeoutRef.current = window.setTimeout(() => {
      finishProgrammaticScroll();
    }, PROGRAMMATIC_SCROLL_FALLBACK_MS);
  }, [finishProgrammaticScroll, getSectionTargetTop]);

  const scrollToSection = useCallback((sectionKey, { focus = false } = {}) => {
    const sectionEl = sectionRefs.current[sectionKey];
    const focusEl = focus ? sectionEl?.querySelector('[data-section-heading]') || sectionEl : null;
    scrollToTarget(sectionKey, sectionEl, focusEl);
  }, [scrollToTarget]);

  // Tab може зупинитися на полі за фіксованою дією, хоча браузер уже вважає
  // його на екрані. Дивимось на реальні краї панелей, зокрема при переносі тексту.
  const keepFocusedControlVisible = event => {
    const control = event.target;
    if (programmaticScrollTopRef.current !== null || !control.matches(':focus-visible')
      || control.closest('[role="dialog"]') || stickyProgressRef.current?.contains(control)
      || publishDockRef.current?.contains(control)) return;
    window.requestAnimationFrame(() => {
      if (document.activeElement !== control || programmaticScrollTopRef.current !== null) return;
      const rect = control.getBoundingClientRect();
      const top = getStickyOffset() + 8;
      const navigationHeight = parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue('--km-bottom-nav-h')) || 0;
      const dock = publishDockRef.current?.getBoundingClientRect();
      const bottom = (dock?.height ? dock.top : window.innerHeight - navigationHeight) - 8;
      if (rect.top < top) window.scrollBy({ top: rect.top - top, behavior: 'auto' });
      else if (rect.bottom > bottom) window.scrollBy({ top: rect.bottom - bottom, behavior: 'auto' });
    });
  };

  useEffect(() => {
    const syncActiveSection = () => {
      const nextActiveKey = getActiveSectionKeyByScroll();
      if (nextActiveKey) setActiveTab(nextActiveKey);
    };
    const handleScroll = () => {
      if (scrollFrameRef.current) return;

      scrollFrameRef.current = window.requestAnimationFrame(() => {
        scrollFrameRef.current = null;

        if (programmaticScrollTopRef.current !== null) {
          if (Math.abs(window.scrollY - programmaticScrollTopRef.current) <= 2) {
            finishProgrammaticScroll();
          }
          return;
        }

        syncActiveSection();
      });
    };
    const handleScrollEnd = () => {
      if (programmaticScrollTopRef.current === null) return;
      finishProgrammaticScroll();
      syncActiveSection();
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('scrollend', handleScrollEnd);

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('scrollend', handleScrollEnd);
      if (scrollFrameRef.current) {
        window.cancelAnimationFrame(scrollFrameRef.current);
        scrollFrameRef.current = null;
      }
    };
  }, [finishProgrammaticScroll, getActiveSectionKeyByScroll]);


  useEffect(() => {
    if (navSections.some(section => section.key === activeTab)) return;
    setActiveTab(firstSectionKey);
  }, [activeTab, firstSectionKey, navSections]);

  const updateSectionOverflow = useCallback(() => {
    const tabs = tabsRef.current;
    if (!tabs) return;
    tabs.parentElement.toggleAttribute('data-overflow-start', tabs.scrollLeft > 1);
    tabs.parentElement.toggleAttribute('data-overflow-end', tabs.scrollWidth - tabs.clientWidth - tabs.scrollLeft > 1);
  }, []);

  useEffect(() => {
    updateSectionOverflow();
    const tabs = tabsRef.current;
    if (!tabs || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(updateSectionOverflow);
    observer.observe(tabs);
    Array.from(tabs.children).forEach(tab => observer.observe(tab));
    return () => observer.disconnect();
  }, [language, navSections, updateSectionOverflow]);

  useEffect(() => {
    const tabsEl = tabsRef.current;
    const activeTabEl = tabRefs.current[activeTab];

    if (!tabsEl || !activeTabEl) return;

    const tabsRect = tabsEl.getBoundingClientRect();
    const activeTabRect = activeTabEl.getBoundingClientRect();
    const targetLeft = tabsEl.scrollLeft
      + activeTabRect.left
      - tabsRect.left
      - ((tabsRect.width - activeTabRect.width) / 2);

    tabsEl.scrollTo?.({ left: Math.max(0, targetLeft), behavior: scrollBehavior() });
    updateSectionOverflow();
  }, [activeTab, updateSectionOverflow]);

  const handleAuthBadgeClick = () => {
    // Статус у шапці — це вхід у блок «Публікація»: там і пояснення, і дія.
    // Досі він після входу не робив нічого, а «Опублікувати» стояло аж під
    // останньою секцією анкети.
    if (isProfileAccessConfirmed) {
      scrollToSection('publish', { focus: true });
      return;
    }

    authHintTimersRef.current.forEach(timerId => window.clearTimeout(timerId));
    scrollToSection('auth', { focus: true });
    if (prefersReducedMotion()) return;
    const sequence = ['email', 'password', 'terms', 'submit'];
    setAuthHintStep('');
    authHintTimersRef.current = sequence.flatMap((step, index) => ([
      window.setTimeout(() => setAuthHintStep(step), 60 + index * 520),
      window.setTimeout(() => setAuthHintStep(''), 460 + index * 520),
    ]));
  };

  const isValidEmail = email => {
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailPattern.test(email);
  };

  const persistUserProfile = persistAccountProfile;

  const [candidateTelegramNonce] = useState(() => (candidate && isTelegramLoginAvailable() ? createTelegramLoginNonce() : ''));

  const handleAuthConfirm = async () => {
    const currentState = stateRef.current || {};
    const normalizedEmail = String(currentState.email || '').trim();
    const password = String(currentState.password || '');
    const miss = {};

    // Кандидатці — одне нагадування замість трьох тостів поспіль: що саме
    // заповнити, щоб анкета збереглась (`candidateAuthReminder`).
    const notify = candidate ? () => {} : null;

    if (!normalizedEmail) {
      miss.email = true;
      (notify || authNotifications.emailRequired)();
    } else if (!isValidEmail(normalizedEmail)) {
      miss.email = true;
      (notify || authNotifications.invalidEmail)();
    }

    if (!password.trim()) {
      miss.password = true;
      (notify || authNotifications.passwordRequired)();
    }

    if (!hasAgreed) {
      miss.terms = true;
      (notify || authNotifications.termsRequired)();
    }

    // На посиланні для кандидаток роль — частина реєстрації: від неї залежить,
    // яку анкету людина заповнюватиме одразу після входу.
    // Тост один: спершу роль (без неї анкети під входом немає зовсім), а вже
    // потім — що лишилось для входу. Обидва під тим самим id, тож повторні
    // дотики не складають з них вежу. Доти без ролі й пошти вилазило два
    // тости один над одним, а тост ролі ще й множився з кожним дотиком.
    if (candidate && !candidateRole) {
      miss.candidateRole = true;
    }

    setMissing(miss);

    if (candidate && miss.candidateRole) {
      toast.error(uiText('Оберіть, ким ви хочете стати: сурогатною мамою чи донором ооцитів', language), { id: 'candidate-auth-reminder' });
      roleCardRef.current?.scrollIntoView?.({ block: 'center', behavior: scrollBehavior() });
    } else if (candidate && (miss.email || miss.password || miss.terms)) {
      toast.error(candidateAuthReminder(miss, normalizedEmail, { telegram: Boolean(candidateTelegramNonce) }), { id: 'candidate-auth-reminder' });
      scrollToSection('auth', { focus: true });
    }

    if (Object.keys(miss).length) return;
    if (authSubmitting) return;
    setAuthSubmitting(true);

    try {
      const { todayDays, todayDash } = getCurrentDate();
      const methods = await fetchSignInMethodsForEmail(auth, normalizedEmail).catch(() => []);
      let userCredential;
      // Із захистом від перебору пошт `fetchSignInMethodsForEmail` мовчить і про
      // наявні акаунти, тож «акаунт уже є» доводить сама відмова реєстрації
      // (`email-already-in-use`) — і тоді це вхід, а не помилка.
      let accountExists = methods.length > 0;
      if (!accountExists) {
        try {
          userCredential = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
        } catch (createError) {
          if (createError?.code !== 'auth/email-already-in-use') throw createError;
          accountExists = true;
        }
      }
      let uploadedInfo;
      let authenticatedProfileLoaded = true;
      const { password: _password, userId: _userId, ...draftProfileData } = stateRef.current;

      if (accountExists) {
        userCredential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
        resetAuthenticatedProfileState();
        activeAuthUidRef.current = userCredential.user.uid;
        latestFetchUidRef.current = userCredential.user.uid;
        setUserId(userCredential.user.uid);
        uploadedInfo = buildAuthSessionPayload({ todayDays, todayDash });
        await persistUserProfile(userCredential.user.uid, uploadedInfo, 'update');
        authenticatedProfileLoaded = await loadAuthenticatedProfile(userCredential.user.uid);
        // Кандидатка з посилання вже заповнила анкету, а пошта виявилась
        // наявним акаунтом: набране не губимо, але й наявного не переписуємо —
        // лише порожні поля анкети стають незбереженими правками, і «Мій
        // профіль» дописує їх на відкритті (`utils/myProfilePendingEdits`).
        if (candidate) {
          rememberCandidateDraftForExistingAccount(userCredential.user.uid, persistedProfileRef.current?.data, draftProfileData);
        }
      } else {
        // Лист не тримає реєстрацію: відмова надіслати його не мусить
        // лишати новий акаунт без анкети (`utils/emailVerification`).
        requestVerificationEmail(userCredential.user, {
          auth,
          language,
          role: draftProfileData.userRole || draftProfileData.role,
        }).catch(error => {
          console.warn('Verification email was not sent:', error?.code || error);
        });
        uploadedInfo = buildAuthProfilePayload({
          email: normalizedEmail,
          userId: userCredential.user.uid,
          todayDays,
          todayDash,
          isRegistration: true,
          extraProfileData: draftProfileData,
        });
        await persistUserProfile(userCredential.user.uid, uploadedInfo, 'set');
      }

      markAuthSession({ email: normalizedEmail, userId: userCredential.user.uid });

      setHasAgreed(true);
      if (authenticatedProfileLoaded) {
        setUserId(userCredential.user.uid);
      }
      setMissing({});
      if (!accountExists) {
        const nextState = {
          ...stateRef.current,
          ...uploadedInfo,
          ...(uploadedInfo.phone ? { phone: getCurrentValue(uploadedInfo.phone) } : {}),
          password: stateRef.current.password,
        };
        stateRef.current = nextState;
        setState(nextState);
      }
      // Кандидатка з посилання далі заповнює анкету у звичайному «Моєму
      // профілі» — з меню й навігацією. Перехід — лише після запису анкети:
      // перемонтований профіль інакше прочитав би порожню картку.
      if (candidate) {
        // Чернетка гостя (роль, пошта) вже лягла в анкету; лишати її на
        // пристрої — означало б підсунути її наступному гостю.
        localStorage.removeItem(MY_PROFILE_DRAFT_STORAGE_KEY);
        navigate('/my-profile', { replace: true });
      }
    } catch (error) {
      const errorCode = String(error?.code || '');

      if (candidate && (errorCode === 'auth/wrong-password' || errorCode === 'auth/invalid-credential')) {
        // Пошта вже має акаунт, а пароль інший: кажемо прямо, що анкета вже є,
        // і як до неї потрапити, а не мовчазне «невірний пароль».
        setMissing(prev => ({ ...prev, password: true }));
        setCandidateExistingEmail(normalizedEmail);
      } else if (errorCode === 'auth/wrong-password' || errorCode === 'auth/invalid-credential') {
        setMissing(prev => ({ ...prev, password: true }));
        authNotifications.wrongPassword();
      } else if (errorCode === 'auth/invalid-email') {
        setMissing(prev => ({ ...prev, email: true }));
        authNotifications.invalidEmail();
      } else if (errorCode === 'auth/weak-password') {
        setMissing(prev => ({ ...prev, password: true }));
        authNotifications.weakPassword();
      } else {
        console.error('auth error', error);
        authNotifications.genericAuthError();
      }
    } finally {
      setAuthSubmitting(false);
    }
  };

  // Роль і згода — спільна умова будь-якого способу входу кандидатки: без
  // ролі невідомо, яку анкету заводити, а без згоди реєструвати не можна.
  const checkCandidateReadyForSignIn = () => {
    const miss = {};
    if (!candidateRole) miss.candidateRole = true;
    if (!hasAgreed) miss.terms = true;
    if (!Object.keys(miss).length) return true;
    setMissing(prev => ({ ...prev, ...miss }));
    if (miss.candidateRole) {
      toast.error(uiText('Оберіть, ким ви хочете стати: сурогатною мамою чи донором ооцитів', language), { id: 'candidate-auth-reminder' });
      roleCardRef.current?.scrollIntoView?.({ block: 'center', behavior: scrollBehavior() });
    } else {
      toast.error('Щоб продовжити, погодьтесь з умовами.', { id: 'candidate-auth-reminder' });
    }
    return false;
  };

  // Вхід кандидатки через Google — вікном, як і у формі входу (`utils/googleAuth`).
  // Новий акаунт одразу отримує роль і все набране; наявний — вхід, а набране
  // лягає лише в порожні поля його анкети.
  const handleCandidateGoogle = async () => {
    if (authSubmitting || !checkCandidateReadyForSignIn()) return;
    setAuthSubmitting(true);
    try {
      const { todayDays, todayDash } = getCurrentDate();
      const draft = stateRef.current || {};
      const credential = await signInWithPopup(auth, createGoogleAuthProvider());
      const uid = credential.user.uid;
      const additional = getAdditionalUserInfo(credential);
      const profileData = buildGoogleProfileData(credential.user, additional?.profile);
      const isNew = Boolean(additional?.isNewUser) || !(await hasAccountRegistration(uid).catch(() => true));
      if (isNew) {
        const uploadedInfo = buildAuthProfilePayload({
          email: profileData.email || '',
          userId: uid,
          userRole: candidateRole,
          todayDays,
          todayDash,
          isRegistration: true,
          // Набране людиною важить більше за імʼя з Google.
          extraProfileData: { ...profileData, ...cleanCandidateDraft(draft), role: candidateRole },
        });
        await persistUserProfile(uid, uploadedInfo, 'set');
      } else {
        const existing = await fetchUserById(uid, { includePhotos: false }).catch(() => null);
        rememberCandidateDraftForExistingAccount(uid, existing, draft);
        void persistUserProfile(uid, buildAuthLoginPayload({ email: profileData.email || '', userId: uid, todayDays, todayDash }), 'update', { revisionNeutral: true })
          .catch(error => console.warn('[candidate] не вдалося записати дату входу', error));
      }
      markAuthSession({ email: profileData.email || '', userId: uid });
      navigate('/my-profile', { replace: true });
    } catch (error) {
      if (isGoogleSignInCancelled(error)) return;
      if (error?.code === 'auth/popup-blocked') {
        toast.error('Браузер заблокував вікно Google. Дозвольте спливні вікна й спробуйте ще раз');
      } else if (error?.code === 'auth/account-exists-with-different-credential') {
        toast.error('Ця пошта вже має акаунт KnowMe. Увійдіть поштою й паролем');
      } else if (error?.code === 'auth/operation-not-allowed' || error?.code === 'auth/unauthorized-domain') {
        toast.error('Вхід через Google ще не ввімкнено. Увійдіть іншим способом');
      } else {
        console.error('[candidate] вхід через Google не вдався', error);
        toast.error('Не вдалося увійти через Google. Спробуйте ще раз або оберіть інший спосіб');
      }
    } finally {
      setAuthSubmitting(false);
    }
  };

  // Telegram — бот у застосунку Telegram, а завершує вхід форма входу: вона
  // чекає номер, питає код і заводить акаунт з роллю зі спроби. Тож тут —
  // лише спроба з роллю, позначка «прийшла з анкети» (форма дописує набране в
  // нову анкету, а наявній — у порожні поля, `markCandidateSignup`) і перехід на форму, що вже чекає.
  const handleCandidateTelegram = event => {
    if (!checkCandidateReadyForSignIn()) {
      event.preventDefault();
      return;
    }
    saveTelegramLoginAttempt({ nonce: candidateTelegramNonce, startedAt: Date.now(), role: candidateRole });
    markCandidateSignup(candidateRole);
    navigate('/login', { state: { returnTo: '/my-profile', candidateRole, termsAccepted: true } });
  };

  // Лист для зміни пароля з попапу «анкета вже є». Відповідь однакова для
  // будь-якої пошти — як і у формі входу.
  const sendCandidatePasswordReset = async () => {
    const email = candidateExistingEmail;
    setCandidateExistingEmail('');
    if (!email) return;
    try {
      await requestPasswordResetEmail(email, { auth, language });
      authNotifications.passwordResetSent(email);
    } catch (error) {
      if (error?.code === 'auth/user-not-found') authNotifications.passwordResetSent(email);
      else if (error?.code === 'auth/too-many-requests') authNotifications.tooManyRequests();
      else authNotifications.genericAuthError();
    }
  };

  const saveState = (nextState, { directFields = [], searchIdFields = [] } = {}) => {
    const targetUserId = userId || nextState?.userId || stateRef.current.userId;
    if (!targetUserId) return Promise.resolve();
    const sessionGeneration = authSessionGenerationRef.current;
    // Покоління незбережених правок у мить виклику: цей запис підтверджує
    // рівно їх, а не новіші правки, що стануть у чергу після нього.
    const capturedPendingGenerations = capturePendingProfileGenerations(targetUserId);

    saveQueueRef.current = saveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        if (
          authSessionGenerationRef.current !== sessionGeneration ||
          auth.currentUser?.uid !== targetUserId
        ) return;
        if (persistedProfileRef.current.uid !== targetUserId) {
          const nodesProfile = await fetchUserById(targetUserId, { includePhotos: false });
          persistedProfileRef.current = {
            uid: targetUserId,
            data: Object.fromEntries(Object.entries(nodesProfile || {}).filter(([key]) => !key.startsWith('__'))),
          };
        }
        const existingData = persistedProfileRef.current.data || {};
        if (
          authSessionGenerationRef.current !== sessionGeneration ||
          auth.currentUser?.uid !== targetUserId
        ) return;
        const { password: _password, ...profileData } = nextState;
        // Дата у формі — `дд.мм.рррр`, у базі — `РРРР-ММ-ДД`. Порівнювати їх
        // у `makeUploadedInfo` без зведення до одного написання означало
        // бачити «нове значення» там, де людина нічого не міняла: після
        // першого ж автозбереження будь-якого поля `birth` щойно створеного
        // акаунта ставав масивом `['1993-04-15', '1993-04-15']`, і картка
        // показувала нерозібрану дату замість віку.
        const normalizedProfileData = normalizeStoredDates({
          ...profileData,
          userRole: profileData.userRole || 'ed',
        });
        // У стані після реєстрації ще може стояти «номер 1, номер 2» гостя.
        if (normalizedProfileData.phone) normalizedProfileData.phone = normalizePhoneFieldValue(normalizedProfileData.phone);
        const uploadedInfo = makeUploadedInfo(existingData, normalizedProfileData);
        directFields.forEach(field => {
          if (Object.prototype.hasOwnProperty.call(normalizedProfileData, field)) {
            uploadedInfo[field] = normalizedProfileData[field];
          }
        });
        // Кілька набраних номерів дописуються до історії, а не замість неї.
        if (Array.isArray(normalizedProfileData.phone)) {
          uploadedInfo.phone = mergePhoneVersions(existingData.phone, normalizedProfileData.phone);
        }
        delete uploadedInfo.password;
        // Галерея пише окремо. Правка анкети, поки Storage ще відповідає,
        // не має переписати перелік фото, який інший запит щойно зберіг.
        delete uploadedInfo.photos;
        delete uploadedInfo.photoThumbs;
        if (searchIdFields.length > 0) {
          await syncUserSearchIdIndex(targetUserId, existingData, uploadedInfo, searchIdFields);
        }
        await persistUserProfile(targetUserId, uploadedInfo, 'check');
        // Записане знімається з незбережених правок — лише ті поля, що
        // відтоді не мінялись (`settlePendingProfileEdits`).
        settlePendingProfileEdits(targetUserId, nextState, capturedPendingGenerations);
        // Записане стає новою базою порівняння — так, як його поклав писач.
        if (persistedProfileRef.current.uid === targetUserId) {
          persistedProfileRef.current = {
            uid: targetUserId,
            data: { ...persistedProfileRef.current.data, ...normalizeStoredDates(uploadedInfo) },
          };
          writeMyProfileCache(targetUserId, persistedProfileRef.current.data);
        }
        shareBlockRef.current?.profileSaved();
      });

    return saveQueueRef.current;
  };

  saveStateRef.current = saveState;

  // Поля нових розділів пишуться напряму (`directFields`): програми й
  // побажання — обʼєкти, а `makeUploadedInfo` зводить значення до історії
  // версій, яка для них нічого не означає.
  const saveRoleField = (name, value) => {
    if (!isAdminEditor) rememberPendingProfileEdit(userId || stateRef.current.userId, name, value, { direct: true });
    const nextState = { ...stateRef.current, [name]: value };
    stateRef.current = nextState;
    setState(nextState);
    if (isAdminEditor) return adminProfile.onCommit(nextState, name);
    triggerAutosave(nextState, { directFields: [name] });
  };

  const triggerAutosave = (nextState, options) => {
    saveState(nextState, options).catch(error => {
      console.warn('Autosave failed in MyProfile.', error);
    });
  };

  const getSectionKeyByField = fieldName => visibleSections.find(section => section.fields.includes(fieldName))?.key || 'personal';

  // Перелік того, чого бракує, веде до самого поля, а не до початку розділу:
  // телефон в «Особистих даних» стоїть під іменем, прізвищем, по батькові й
  // поштою, і прокрутка до шапки розділу лишала його за нижньою панеллю —
  // тост казав «заповніть Телефон», а поля на екрані не було.
  const scrollToField = (fieldName, event) => {
    const sectionKey = getSectionKeyByField(fieldName);
    const fieldEl = pageRef.current?.querySelector(`[data-profile-field="${fieldName}"]`);
    if (!fieldEl) {
      scrollToSection(sectionKey, { focus: true });
      return;
    }
    // На телефоні дотик спершу показує поле. Tab або Enter переносить фокус
    // від списку пропусків до контрола, з якого треба продовжити заповнення.
    const keyboardActivation = event ? event.detail === 0 : document.activeElement?.matches(':focus-visible');
    const shouldFocus = keyboardActivation || !window.matchMedia?.('(pointer: coarse)').matches;
    const focusEl = shouldFocus ? fieldEl.querySelector('input:not([type="hidden"]):enabled, textarea:enabled, select:enabled, button:enabled') : null;
    scrollToTarget(sectionKey, fieldEl, focusEl);
    // Підсвітка — на тому самому вузлі, без стану сторінки: перемальовувати
    // всю анкету заради двох секунд кольору не варто. Повторний дотик
    // перезапускає анімацію (знімається атрибут, і браузер бачить новий).
    fieldEl.removeAttribute('data-highlight');
    void fieldEl.offsetWidth;
    fieldEl.setAttribute('data-highlight', '');
    window.clearTimeout(fieldEl.__highlightTimer);
    fieldEl.__highlightTimer = window.setTimeout(() => fieldEl.removeAttribute('data-highlight'), 2600);
  };

  // Плашка «Програм» веде до самого поля (`/my-profile?field=birth`): раз,
  // щойно анкета дочиталась, — поки їде заставка, поля ще немає.
  const requestedField = isAdminEditor ? '' : new URLSearchParams(location.search).get('field') || '';
  const handledFieldRef = useRef('');
  useEffect(() => {
    if (!requestedField || profileLoading || handledFieldRef.current === requestedField || !fieldsMap.has(requestedField)) return undefined;
    const timer = window.setTimeout(() => {
      handledFieldRef.current = requestedField;
      scrollToField(requestedField);
    }, 300);
    return () => window.clearTimeout(timer);
    // Сама прокрутка в залежностях перезапускала б таймер на кожен рендер.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileLoading, requestedField]);

  // Тост «Заповніть обовʼязкове поле» мусить назвати поле так само, як його
  // підписує форма: агенція бачила «Ім’я» замість «Назва агенції» (підпис ролі
  // — `resolveMyProfileFieldText`), а розділ програм, який полем у довіднику
  // не є, — сирим ключем «programs».
  const resolveRequiredFieldLabel = fieldName => {
    // Схована програма — це не відсутня: «додайте хоча б одну» агенція з
    // програмою читала як збій. Просимо показати.
    if (fieldName === 'programs') {
      return uiText(ownProgramsCount > 0 ? 'Програми — покажіть хоча б одну' : 'Програми — додайте хоча б одну', language);
    }
    if (CUSTOM_FIELD_LABELS[fieldName]) return uiText(CUSTOM_FIELD_LABELS[fieldName], language);
    const roleText = resolveMyProfileFieldText(fieldName, fieldName === 'agencyName' ? organisationRole : sectionTitleRole, rolesList);
    if (roleText.label) return uiText(roleText.label, language);
    return getFieldLabel(fieldsMap.get(fieldName), language) || fieldName;
  };

  // Один перелік для лічильника, підказок і перевірки перед публікацією.
  const listRequiredProfileFields = (onlyRole = '', currentState = stateRef.current || {}) => {
    let sectionRole = '';
    const sectionsToValidate = !onlyRole || rolesList.length < 2
      ? visibleSections
      : visibleSections.filter(section => {
        if (section.anketaRole) sectionRole = section.anketaRole;
        const belongsToSameQuestionnaire = sectionRole === onlyRole
          || (PERSON_ROLES.includes(sectionRole) && PERSON_ROLES.includes(onlyRole))
          || (ORGANISATION_ROLES.includes(sectionRole) && ORGANISATION_ROLES.includes(onlyRole));
        return SHARED_SECTION_KEYS.has(section.key) || belongsToSameQuestionnaire;
      });
    return [...new Set(sectionsToValidate
      .flatMap(section => listSectionPublishFields(section, onlyRole ? [onlyRole] : rolesList, currentState))
      // A shared person block is tagged with whichever of `ed`/`sm` was
      // assigned first. Reuse it for the other person role, but apply that
      // role's own questionnaire: an SM must not be blocked by donor-only
      // appearance and lifestyle fields merely because an ED role also exists.
      .filter(fieldName => onlyRole !== 'sm' || !SURROGATE_HIDDEN_FIELDS.has(fieldName))
      // «Особисті дані» спільні для всіх анкет, але дата народження й
      // сімейний стан у них — питання донорки чи СМ. Агенція, яка ще й СМ,
      // публікуючи агентську анкету, діставала тост «заповніть дату
      // народження, сімейний стан» і не публікувалась без даних анкети СМ.
      .filter(fieldName => !onlyRole || rolesList.length < 2 || PERSON_ROLES.includes(onlyRole)
        || !personSharedFieldNames.has(fieldName)))];
  };

  const listMissingRequiredFields = (onlyRole = '', currentState = stateRef.current || {}) => (
    listRequiredProfileFields(onlyRole, currentState).filter(fieldName => fieldName === 'programs'
      ? ownVisiblePrograms.length === 0
      : String(currentState[fieldName] ?? '').trim() === ''
        // Поле приймає й рік чи місяць — читаємо тим самим розбором.
        || (fieldName === 'lastDelivery' && !readDeliveryDate(currentState[fieldName]).ok))
  );

  const validateRequiredProfileFields = (onlyRole = '') => {
    const missingFieldNames = listMissingRequiredFields(onlyRole);
    const miss = {};
    missingFieldNames.forEach(fieldName => {
      miss[fieldName] = true;
    });

    setMissing(prev => ({ ...prev, ...miss }));

    if (!missingFieldNames.length) return true;

    const labels = missingFieldNames.slice(0, MISSING_FIELDS_TOAST_LIMIT).map(resolveRequiredFieldLabel);
    const rest = missingFieldNames.length - labels.length;
    toast.error(rest > 0
      ? uiText('Щоб опублікувати, заповніть: {labels} і ще {count}', language, { labels: labels.join(', '), count: rest })
      : uiText('Щоб опублікувати, заповніть: {labels}', language, { labels: labels.join(', ') }),
    { id: 'my-profile-missing-fields', duration: 6000 });
    scrollToField(missingFieldNames[0]);
    return false;
  };

  // Публікацію з «Як бачить користувач» робить адмін, а не власниця: запис
  // іде адмінським збереженням картки (`adminProfile.onCommit` →
  // `handleSubmit` в `AddNewProfile`), бо `saveState` пише лише власну анкету.
  // Помилку запису показує сам `AddNewProfile`, тож тост успіху — лише власниці.
  // Перелік вподобаних (`setOwnLikedAudienceEntries`) веде лише власниця:
  // адмінська публікація для всіх знімає `publishAudience`, і картка без
  // `audience` доступу за тими записами вже не дає.
  const savePublication = (nextState, directFields) => (isAdminEditor
    ? Promise.resolve(adminProfile.onCommit(nextState, directFields))
    : saveState(nextState, { directFields }));
  const announcePublication = message => {
    if (!isAdminEditor) toast.success(uiText(message, language));
  };

  const publishProfile = async () => {
    if (!isProfileAccessConfirmed) {
      await handleAuthConfirm();
      if (!stateRef.current.userId && !userId) {
        return;
      }
    }

    if (!validateRequiredProfileFields()) {
      return;
    }

    const wasLikedAudience = isLikedAudienceProfile(stateRef.current);
    const nextState = { ...stateRef.current, publish: true, publishAudience: null };
    stateRef.current = nextState;
    setState(nextState);

    try {
      await savePublication(nextState, ['publish', 'publishAudience']);
      if (wasLikedAudience && !isAdminEditor) await closeLikedAudience();
      if (!isAdminEditor) localStorage.removeItem(MY_PROFILE_DRAFT_STORAGE_KEY);
      announcePublication('Анкету опубліковано');
    } catch (error) {
      console.error('publish error', error);
      toast.error(uiText('Не вдалося опублікувати анкету. Спробуйте ще раз', language));
    }
  };

  // «Приховати» — це два записи, а не один: `publish: false` в анкеті і
  // `feedDate: false` у картці стрічки. Другий іде сам, разом зі збереженням:
  // `publish` потрапляє в `directFields`, тобто доїжджає до писача навіть
  // будучи `false`, а той перебудовує проєкцію (`buildMatchingCardProjection`),
  // де знятій публікації відповідає саме `false`.
  //
  // Чому `false`, а не видалення ключа: «сховали» і «ще не публікували» — різні
  // стани. Обидва поза стрічкою, але пошук показує друге і мовчить про перше,
  // тож стерти позначку означало б повернути сховану анкету у видачу.
  //
  // Схована анкета не лишає й кола вподобаних: «приховати» означає «нікому».
  const hideProfile = async () => {
    const wasLikedAudience = isLikedAudienceProfile(stateRef.current);
    const wasVisible = stateRef.current.publish === true || wasLikedAudience;
    const ownerUid = userId || stateRef.current.userId;
    const nextState = { ...stateRef.current, publish: false, publishAudience: NOBODY_AUDIENCE };
    setHideFailed(false);
    stateRef.current = nextState;
    setState(nextState);

    try {
      await savePublication(nextState, ['publish', 'publishAudience']);
      // Повтор після збою (`hideFailed`) дочищає й перелік вподобаних: стан уже
      // «сховано», тож сам про колишнє коло не памʼятає.
      if ((wasLikedAudience || hideFailed) && !isAdminEditor) await closeLikedAudience();
      // Відмову бази на картці її писач ковтає (`syncMatchingCardIndex`), а
      // «анкету не бачитиме ніхто» мусить бути правдою — тож перечитуємо.
      if (!isAdminEditor && !(await readOwnCardHidden(ownerUid))) throw new Error('card is still visible');
      announcePublication(wasVisible ? 'Анкету знято з публікації' : 'Анкету не бачитиме ніхто');
    } catch (error) {
      console.error('hide profile error', error);
      // Стан лишається «сховано»: повернуте `publish: true` найближче
      // автозбереження іншого поля записало б у базу й опублікувало анкету
      // знову. Екран натомість попереджає й дає повторити.
      setHideFailed(true);
      toast.error(uiText('Не вдалося зняти анкету з публікації. Спробуйте ще раз', language));
    }
  };

  /*
   * Публікація по ролях. Модель даних та сама: `publish` — чи є картка в
   * стрічці взагалі, `hiddenRoles` — які з анкет вона не несе. Опублікована
   * роль = картка опублікована і роль не схована. Тож поки картку не
   * опубліковано, «Опублікувати» одну роль означає опублікувати картку й
   * сховати решту ролей: інші анкети людина ще не випускала. А зняти
   * останню видиму роль — це зняти з публікації картку цілком.
   */
  const publishRole = async role => {
    if (!isProfileAccessConfirmed) {
      await handleAuthConfirm();
      if (!stateRef.current.userId && !userId) return;
    }
    if (!validateRequiredProfileFields(role)) return;
    // Анкета, відкрита колу вподобаних, уже видима — її ролі лишаються як є,
    // а публікація для всіх це коло знімає.
    const wasLikedAudience = isLikedAudienceProfile(stateRef.current);
    const wasPublished = stateRef.current.publish === true || wasLikedAudience;
    const nextHidden = wasPublished
      ? hiddenRoles.filter(item => item !== role)
      : rolesList.filter(item => item !== role);
    const nextState = { ...stateRef.current, publish: true, publishAudience: null, hiddenRoles: nextHidden.join(',') };
    stateRef.current = nextState;
    setState(nextState);
    try {
      await savePublication(nextState, ['publish', 'publishAudience', 'hiddenRoles']);
      if (wasLikedAudience && !isAdminEditor) await closeLikedAudience();
      if (!isAdminEditor) localStorage.removeItem(MY_PROFILE_DRAFT_STORAGE_KEY);
      announcePublication('Анкету опубліковано');
    } catch (error) {
      console.error('publish role error', error);
      toast.error(uiText('Не вдалося опублікувати анкету. Спробуйте ще раз', language));
    }
  };

  /*
   * Публікація «лише для вподобаних» (`utils/likedAudience`).
   *
   * Записів три, і порядок у них не випадковий. Спершу анкета: `publish:
   * false` + `publishAudience` перебудовують картку на `feedDate: false` +
   * `audience: 'liked'`, тобто зі стрічки вона зникає для всіх тим самим
   * записом. Потім обернений перелік для вже поставлених вподобань — адреса,
   * за якою агенція знайде анкету. А між ними картку перечитують: писач
   * картки (`syncMatchingCardIndex`) відмову бази ковтає — збереження анкети
   * не має падати через картку, — тож без перечитування людина думала б, що
   * її бачать вподобані, коли картка так і лишилась без `audience`. Доти
   * перечитування ловило нерозгорнуті правила (писач тоді клав картку без
   * поля навмисно); з 09.11 правила викочує CI, і відступу без поля немає, але
   * перевірка лишається: це єдиний доказ, що запис картки справді ліг.
   */
  //
  // Вмикається режим лише після підтвердження в модалці
  // (`likedAudienceConfirm`): нові агенції, клініки й батьки зʼявляються
  // постійно, і анкети вони не побачать, доки людина сама їх не вподобає, —
  // тобто вона бере на себе час від часу заходити й перевіряти стрічку. Це
  // треба сказати до рішення, а не після. Обовʼязкові поля перевіряються ще
  // до модалки: інакше людина погоджувалась би на режим, а у відповідь
  // діставала «заповніть поле».
  const prepareLikedAudiencePublication = () => {
    const currentState = stateRef.current || {};
    const wasVisible = currentState.publish === true || isLikedAudienceProfile(currentState);
    const nextHidden = wasVisible ? hiddenRoles : [];
    const shownRoles = rolesList.filter(role => !nextHidden.includes(role));
    const rolesToValidate = rolesList.length > 1 ? shownRoles : [''];
    if (!rolesToValidate.every(role => validateRequiredProfileFields(role))) return null;
    return { currentState, nextHidden };
  };

  const requestLikedAudiencePublication = async () => {
    if (!isProfileAccessConfirmed) {
      await handleAuthConfirm();
      if (!stateRef.current.userId && !userId) return;
    }
    if (!prepareLikedAudiencePublication()) return;
    setClearRoleTarget('');
    setShowInfoModal('likedAudienceConfirm');
  };

  const publishToLikedAudience = async () => {
    setShowInfoModal(false);
    const prepared = prepareLikedAudiencePublication();
    if (!prepared) return;
    const { currentState, nextHidden } = prepared;

    const nextState = {
      ...currentState,
      publish: false,
      publishAudience: LIKED_AUDIENCE,
      hiddenRoles: nextHidden.join(','),
    };
    stateRef.current = nextState;
    setState(nextState);
    const ownerUid = userId || nextState.userId;
    try {
      await saveState(nextState, { directFields: ['publish', 'publishAudience', 'hiddenRoles'] });
      localStorage.removeItem(MY_PROFILE_DRAFT_STORAGE_KEY);
      const cardShared = await readOwnCardLikedAudience(ownerUid).catch(() => false);
      if (!cardShared) {
        rememberOwnLikedAudience(ownerUid, false);
        toast.error(uiText(
          'Анкету сховано від усіх, але показ лише вподобаним увімкнути не вдалося. Спробуйте ще раз або напишіть адміністраторові',
          language,
        ), { duration: 8000 });
        return;
      }
      const entries = await setOwnLikedAudienceEntries(ownerUid, true);
      if (entries.ok) setLikedAudienceCount(entries.count);
      if (!entries.ok) {
        toast.error(uiText(
          'Анкету відкрито лише вподобаним, але агенції поки не знайдуть її у стрічці. Спробуйте ще раз пізніше',
          language,
        ), { duration: 8000 });
      } else {
        toast.success(uiText(entries.count
          ? 'Анкету бачать лише ті, кого ви вподобали'
          : 'Анкету сховано від усіх. Її побачать ті, кого ви вподобаєте', language));
      }
    } catch (error) {
      console.error('publish to liked audience error', error);
      toast.error(uiText('Не вдалося опублікувати анкету. Спробуйте ще раз', language));
    }
  };

  // Вимкнути режим — зняти й адреси, за якими агенції знаходили анкету.
  // Доступу вони вже не дають (картка без `audience`), тож відмова тут лише
  // лишає в їхніх переліках мертвий запис, і збереження вона не валить.
  const closeLikedAudience = async () => {
    const ownerUid = userId || stateRef.current?.userId;
    if (!ownerUid) return;
    setLikedAudienceCount(null);
    await setOwnLikedAudienceEntries(ownerUid, false);
  };

  const unpublishRole = async role => {
    const visible = rolesList.filter(item => !hiddenRoles.includes(item));
    if (visible.length <= 1 || (visible.length === 1 && visible[0] === role)) {
      await hideProfile();
      return;
    }
    const previousState = stateRef.current;
    const nextState = {
      ...previousState,
      hiddenRoles: [...hiddenRoles.filter(item => item !== role), role].join(','),
    };
    stateRef.current = nextState;
    setState(nextState);
    try {
      await savePublication(nextState, ['hiddenRoles']);
      announcePublication('Анкету знято з публікації');
    } catch (error) {
      console.error('unpublish role error', error);
      if (stateRef.current === nextState) {
        stateRef.current = previousState;
        setState(previousState);
      }
      toast.error(uiText('Не вдалося зняти анкету з публікації. Спробуйте ще раз', language));
    }
  };

  /**
   * «Очистити все» — це стирання полів, а не видалення анкети.
   *
   * Видалення профілю робить пошта (пункт меню «Видалити анкету»): акаунт,
   * реакції й сліди в чужих списках знімає людина, а не кнопка. А тут відповідь
   * на інше питання — «я більше не хочу, щоб про мене це знали»: поля
   * забиваються порожніми рядками, і анкета йде зі стрічки.
   *
   * Порожній рядок їде звичайним шляхом збереження, **без** `directFields`:
   * саме так `makeUploadedInfo` дописує його останньою версією поля
   * (`['Оксана', '']`) — тобто позначкою стирання, яку розуміють і картка
   * стрічки, і відкрита анкета. Прямий запис поклав би туди сам рядок і
   * загубив би історію, якої людина не просила знищувати.
   *
   * `publish` навпаки лишається прямим: `false` мусить доїхати до писача, бо
   * саме він перебудовує проєкцію, де знятій публікації відповідає `feedDate:
   * false` (див. `hideProfile`).
   */
  /*
   * Очищення оптимістичне: модалка закривається й поля порожніють тієї ж
   * миті, а запис іде слідом. Доки модалка чекала на `saveState` (черга,
   * читання анкети, кілька вузлів RTDB, програми), вона висіла кілька
   * секунд після «Очистити», і здавалось, що дотик не спрацював. Відмова
   * повертає стан, якщо людина тим часом нічого не змінила, і каже про це.
   */
  // Повертає, чи відкат справді відбувся: після нової правки на екрані вже
  // не очищена анкета, і відкочувати її (а з нею й незбережене) не можна.
  const rollbackClear = (previousState, nextState) => {
    if (stateRef.current !== nextState) return false;
    stateRef.current = previousState;
    setState(previousState);
    return true;
  };

  // `publish` і `publishAudience` пишуться напряму, як і обʼєкти.
  const CLEAR_DIRECT_FIELDS = ['publish', 'publishAudience'];
  const rememberClearedFields = (names, clearedState) => {
    const pendingUid = userId || stateRef.current.userId;
    names.forEach(name => {
      rememberPendingProfileEdit(pendingUid, name, clearedState[name], {
        direct: OBJECT_PROFILE_FIELDS.has(name) || CLEAR_DIRECT_FIELDS.includes(name),
        searchId: isSearchIdIndexedField(name),
      });
    });
  };

  const clearProfileFields = async () => {
    const currentState = stateRef.current || {};
    // Уточнення та старі ознаки організації теж належать анкеті.
    const clearableFields = [...visibleSections.flatMap(section => section.fields), ...FOLLOW_UP_FIELD_NAMES, 'orgFeatures']
      .filter(name => !CLEAR_ALL_PROTECTED_FIELDS.has(name) && name !== 'programs')
      .filter(name => String(currentState[name] ?? '').trim() !== '');

    const wasLikedAudience = isLikedAudienceProfile(currentState);
    const nextState = { ...currentState, publish: false, publishAudience: null };
    // Побажання батьків — обʼєкт, а не поле з історією версій:
    // порожній рядок у них не «позначка стирання», а битий запис. Вони
    // знімаються цілком (`null`) і напряму, як і `publish`.
    const objectFields = clearableFields.filter(name => OBJECT_PROFILE_FIELDS.has(name));
    clearableFields.forEach(name => { nextState[name] = OBJECT_PROFILE_FIELDS.has(name) ? null : ''; });
    // Стерте — теж правка: незбережене до цього (старе значення, що чекало
    // звʼязку) інакше лягло б поверх очищеної анкети на наступному відкритті й
    // повернуло б те, що людина щойно стерла. Зняття з публікації — частина
    // тієї самої дії: досилання очищення без нього лишило б порожню анкету в
    // стрічці.
    const pendingClearFields = [...clearableFields, ...CLEAR_DIRECT_FIELDS];
    rememberClearedFields(pendingClearFields, nextState);
    stateRef.current = nextState;
    setState(nextState);
    localStorage.removeItem(MY_PROFILE_DRAFT_STORAGE_KEY);
    setShowInfoModal(false);
    setClearRoleTarget('');
    toast.success(uiText('Анкету очищено й знято з публікації', language));

    setIsClearingProfile(true);
    try {
      await saveState(nextState, { directFields: ['publish', 'publishAudience', ...objectFields] });
      // Посилання на очищену анкету показувало б те, що людина щойно стерла.
      await shareBlockRef.current?.revokeShares();
      if (wasLikedAudience) await closeLikedAudience();
      // Програми лежать окремо від анкети, тож і знімаються окремо.
      if (ownProgramsCount && programsOwnerId) await saveCardPrograms(programsOwnerId, {});
    } catch (error) {
      console.error('clear profile error', error);
      // Очищення не вдалось — незбережене мусить знову нести те, що лишилось
      // на екрані, а не стерте: інакше наступне відкриття таки стерло б анкету.
      // Але лише коли екран справді відкотили: правка, зроблена поки летіло
      // очищення, лишає на екрані очищене, і незбережене мусить казати те саме.
      if (rollbackClear(currentState, nextState)) rememberClearedFields(pendingClearFields, currentState);
      toast.error(uiText('Не вдалося очистити анкету. Спробуйте ще раз', language));
    } finally {
      setIsClearingProfile(false);
    }
  };

  /*
   * Поля однієї анкети — розділи з її `ownerRole`, а не спільні «Особисті
   * дані» й «Соцмережі». До них додаються поля ролі, яких форма зараз не
   * питає, але які лежать в анкеті (донорське СМ, давні побажання батьків):
   * «очистити» означає стерти записане, а не лише видиме.
   */
  const listAnketaFields = role => {
    const fromSections = visibleSections
      .filter(section => section.ownerRole === role)
      .flatMap(section => section.fields);
    const recorded = role === 'ip'
      ? [...PARENT_ROLE_FIELDS]
      : PERSON_ROLES.includes(role)
        ? [...DONOR_ROLE_FIELDS]
        : ORGANISATION_ROLES.includes(role) ? ['agencyName', 'orgFeatures'] : [];
    return [...new Set([...fromSections, ...recorded])]
      .filter(name => name !== 'programs' && !CLEAR_ALL_PROTECTED_FIELDS.has(name));
  };
  const hasFieldValue = (source, name) => {
    const value = source[name];
    if (value && typeof value === 'object' && !Array.isArray(value)) return Object.keys(value).length > 0;
    return String(getCurrentValue(value) ?? '').trim() !== '';
  };
  const anketaHasData = (role, source) => (
    listAnketaFields(role).some(name => hasFieldValue(source, name))
    || (role === programsRole && ownProgramsCount > 0)
  );

  // Остання анкета з даними — та, крім якої в людини не лишається нічого
  // свого: решта ролей уже порожні. Тоді «очистити» означає те саме, що
  // «Очистити анкету»: зникають і імʼя, прізвище, телефон, соцмережі. Поки
  // спільне лишалось, людина, очистивши всі анкети по черзі, бачила в
  // профілі своє імʼя й номер і не розуміла, що ж тоді очистилось.
  const isLastFilledAnketa = role => rolesList.length > 1
    && rolesList.filter(item => item !== role).every(item => !anketaHasData(item, stateRef.current || {}));

  const clearsWholeProfile = role => {
    const sharesFields = rolesList.filter(item => item !== role).some(item => (
      (PERSON_ROLES.includes(role) && PERSON_ROLES.includes(item))
      || (ORGANISATION_ROLES.includes(role) && ORGANISATION_ROLES.includes(item))
    ));
    return !sharesFields && isLastFilledAnketa(role);
  };

  // Підтвердження — та сама модалка, що й у «Очистити анкету»
  // (`clearRoleTarget`), а не системне вікно браузера: дві незворотні дії
  // однієї сторінки питали людину двома різними вікнами.
  const clearRoleFields = async role => {
    const currentState = stateRef.current || {};
    const sameKindRoles = rolesList.filter(item => (
      (PERSON_ROLES.includes(role) && PERSON_ROLES.includes(item))
      || (ORGANISATION_ROLES.includes(role) && ORGANISATION_ROLES.includes(item))
    ));
    // Коли дві ролі користуються тими самими полями, «очистити одну» означає
    // прибрати саме роль, не стираючи дані сусідньої анкети.
    const sharesFields = sameKindRoles.length > 1;
    if (clearsWholeProfile(role)) {
      await clearProfileFields();
      return;
    }
    const fields = sharesFields
      ? []
      : listAnketaFields(role).filter(name => hasFieldValue(currentState, name));
    const nextState = { ...currentState };
    const directFields = [];
    fields.forEach(name => {
      nextState[name] = OBJECT_PROFILE_FIELDS.has(name) ? null : '';
      if (OBJECT_PROFILE_FIELDS.has(name)) directFields.push(name);
    });
    rememberClearedFields(fields, nextState);
    stateRef.current = nextState;
    setState(nextState);
    setShowInfoModal(false);
    setClearRoleTarget('');
    toast.success(uiText('Дані ролі очищено', language));

    try {
      if (fields.length) await saveState(nextState, { directFields });
      if (PERSON_ROLES.includes(role)) await shareBlockRef.current?.revokeShares({ role });
      // У батьків «одного роду» ролей немає (`sameKindRoles` порожній), а
      // програми їхні — коли поруч немає організації (`programsRole`).
      if (role === programsRole && !sharesFields && programsOwnerId) {
        await saveCardPrograms(programsOwnerId, {});
      }
      if (sharesFields) await toggleUserRole(role);
    } catch (error) {
      console.error('clear role error', error);
      if (rollbackClear(currentState, nextState)) rememberClearedFields(fields, currentState);
      toast.error(uiText('Не вдалося очистити дані ролі. Спробуйте ще раз', language));
    }
  };

  // Відповідь чіпом пишеться одразу, без blur. `extra` — поля, які ця
  // відповідь робить зайвими (нюанси кесаревого після «Не було»).
  const commitChoice = (name, value, extra = {}) => {
    setCustomOptionMode(prev => ({ ...prev, [name]: false }));
    const nextState = { ...stateRef.current, [name]: value, ...extra };
    [name, ...Object.keys(extra)].forEach(key => editedFieldsRef.current.add(key));
    // Відповідь чіпом — така сама правка, як набране поле: без звʼязку вона
    // мусить пережити вкладку (`utils/myProfilePendingEdits`).
    if (!isAdminEditor) {
      const pendingUid = userId || stateRef.current.userId;
      Object.entries({ [name]: value, ...extra }).forEach(([key, nextValue]) => {
        rememberPendingProfileEdit(pendingUid, key, nextValue, { searchId: isSearchIdIndexedField(key) });
      });
    }
    setMissing(prev => ({ ...prev, [name]: false }));
    stateRef.current = nextState;
    setState(nextState);
    if (isAdminEditor) return adminProfile.onCommit(nextState, [name, ...Object.keys(extra)]);
    triggerAutosave(nextState);
  };

  // Уточнення, яке втратило сенс після нової відповіді, стирається разом із
  // нею — але лише записане: порожній рядок у полі, якого не було, зайвий.
  const followUpReset = (name, nextValue) => {
    const followUp = FOLLOW_UP_FIELDS[name];
    if (!followUp || followUp.when(nextValue)) return {};
    return String(getCurrentValue(stateRef.current?.[followUp.name]) ?? '').trim() ? { [followUp.name]: '' } : {};
  };

  const renderClearButton = (name, field, onClear) => (
    <ClearFieldButton
      type="button"
      onMouseDown={event => event.preventDefault()}
      onClick={onClear || (() => clearFieldValue(name, field))}
      aria-label={uiText('Очистити поле', language)}
    >
      <FiX size={16} />
    </ClearFieldButton>
  );

  const renderTextControl = ({ name, field, value, placeholder, multiline = false, inputMode, labelledBy, describedBy }) => {
    const Control = multiline ? TextArea : Input;
    return (
      <FieldControl>
        <Control
          id={fieldControlId(name)}
          value={value}
          $missing={missing[name]}
          placeholder={placeholder}
          inputMode={inputMode}
          aria-labelledby={labelledBy}
          aria-describedby={describedBy}
          aria-invalid={missing[name] || undefined}
          onChange={e => updateFieldValue(name, e.target.value, field)}
          onBlur={e => saveFieldValue(name, e.target.value, field)}
        />
        {value ? renderClearButton(name, field) : null}
      </FieldControl>
    );
  };

  // Уточнення під відповіддю: окреме поле анкети (`FOLLOW_UP_FIELDS`), а не
  // заміна відповіді, тож «Один» лишається «Один», хай що дописали.
  const renderFollowUp = (name, roleText) => {
    const followUp = FOLLOW_UP_FIELDS[name];
    if (!followUp || !followUp.when(state[name])) return null;
    const followUpField = { name: followUp.name };
    return (
      <CustomOptionWrap data-profile-field={followUp.name}>
        <FollowUpLabel as="label" htmlFor={fieldControlId(followUp.name)}>{uiText(followUp.label, language)} <span>{uiText('необовʼязково', language)}</span></FollowUpLabel>
        {renderTextControl({
          name: followUp.name,
          field: followUpField,
          value: getCurrentValue(state[followUp.name]) || '',
          placeholder: uiText(roleText.detailPlaceholder || '', language),
        })}
      </CustomOptionWrap>
    );
  };

  const renderChoiceChip = ({ key, selected, label, onClick, missingField }) => (
    <Chip
      key={key}
      selected={selected}
      aria-pressed={selected}
      $missing={missingField}
      onClick={onClick}
      type="button"
    >
      {selected ? <FaCheck size={11} aria-hidden="true" /> : null}
      {label}
    </Chip>
  );

  const renderField = (name) => {
    const field = fieldsMap.get(name);
    if (!field) return null;
    const roleText = resolveMyProfileFieldText(name, name === 'agencyName' ? organisationRole : sectionTitleRole, rolesList);
    const label = roleText.label ? uiText(roleText.label, language) : getFieldLabel(field, language);
    // Навіщо поле і як на нього відповісти — дрібним рядком під підписом:
    // без пояснення день місячних пропустили всі три СМ 23.10, а «Кількість
    // пологів» СМ читали як кількість власних дітей.
    const fieldHint = name === 'lastCycle'
      ? uiText('Це допоможе спрогнозувати дату прийому.', language)
      : roleText.hint ? uiText(roleText.hint, language) : '';
    const labelId = fieldLabelId(name);
    const hintId = fieldHint ? fieldHintId(name) : undefined;
    const head = (forControl = false) => <>
      <Label id={labelId} as={forControl ? 'label' : undefined} htmlFor={forControl ? fieldControlId(name) : undefined}>{label}</Label>
      {fieldHint ? <FieldHint id={hintId}>{fieldHint}</FieldHint> : null}
    </>;
    const groupLabel = { role: 'group', 'aria-labelledby': labelId, 'aria-describedby': hintId };
    // Останні пологи — набрана дата з власним розбором: чому — у
    // `LastDeliveryField`.
    if (name === 'lastDelivery') {
      return <Field key={name} data-profile-field={name}>
        {head(true)}
        <LastDeliveryField
          inputId={fieldControlId(name)}
          describedBy={hintId}
          value={state[name]}
          language={language}
          onCommit={next => saveFieldValue(name, next, field)}
        />
      </Field>;
    }
    const fieldPlaceholder = roleText.placeholder ? uiText(roleText.placeholder, language) : asExamplePlaceholder(getFieldPlaceholder(field, language), language);
    const val = state[name] || '';

    if (name === 'reward') {
      return <Field key={name} data-profile-field={name}>
        {head(true)}
        <RewardField
          value={getCurrentValue(val) || ''}
          placeholder={fieldPlaceholder}
          language={language}
          missing={missing[name]}
          hintId={hintId}
          onCommit={next => saveFieldValue(name, next, field)}
        />
      </Field>;
    }

    // Кілька відповідей разом: у своєму місті, в іншому, за кордоном.
    if (name === 'programPlace') {
      const places = parseProgramPlaces(val);
      return <Field key={name} data-profile-field={name}>
        {head()}
        <ChipRow {...groupLabel}>
          {PROGRAM_PLACE_CHOICES.map(choice => {
            const selected = places.includes(choice.value);
            return renderChoiceChip({
              key: `${name}-${choice.value}`,
              selected,
              label: uiText(choice.label, language),
              missingField: missing[name],
              onClick: () => {
                const nextValue = encodeProgramPlaces(selected
                  ? places.filter(code => code !== choice.value)
                  : [...places, choice.value]);
                commitChoice(name, nextValue, followUpReset(name, nextValue));
              },
            });
          })}
        </ChipRow>
        {renderFollowUp(name, roleText)}
      </Field>;
    }

    // Готові варіанти «Мого профілю» замість спільного довідника: куріння й
    // алкоголь (`MY_PROFILE_HABIT_CHOICES`), «Ні / Так» з подробицею після
    // «Так» (`YES_WITH_DETAILS_FIELDS`). Кесарів лишився на довіднику
    // («Ні / 1 / 2 / Свій варіант») — так вирішила власниця продукту.
    const ownChoices = MY_PROFILE_HABIT_CHOICES[name]
      || (YES_WITH_DETAILS_FIELDS.includes(name) ? [{ value: 'No', label: 'Ні' }, { value: 'Yes', label: 'Так' }] : null);
    if (ownChoices) {
      const withDetails = YES_WITH_DETAILS_FIELDS.includes(name);
      const chosen = withDetails
        ? readYesWithDetails(val)
        : ownChoices.find(choice => choice.value.toLowerCase() === String(val).trim().toLowerCase())?.value || '';
      // Записана колись своя відповідь («кинула 2 роки тому») лишається на
      // екрані полем, а не зникає.
      const legacyCustom = !withDetails && String(val).trim() !== '' && !chosen;
      const details = withDetails ? readYesDetails(val) : '';
      return <Field key={name} data-profile-field={name}>
        {head()}
        <ChipRow {...groupLabel}>
          {ownChoices.map(choice => {
            const selected = chosen === choice.value;
            return renderChoiceChip({
              key: `${name}-${choice.value}`,
              selected,
              label: uiText(choice.label, language),
              missingField: missing[name],
              onClick: () => {
                const nextValue = selected ? '' : choice.value;
                commitChoice(name, nextValue, followUpReset(name, nextValue));
              },
            });
          })}
          {legacyCustom ? renderChoiceChip({ key: `${name}-custom-option`, selected: true, label: uiText('Свій варіант', language), onClick: () => {} }) : null}
        </ChipRow>
        {legacyCustom ? (
          <CustomOptionWrap>
            {renderTextControl({ name, field, value: val, placeholder: uiText(roleText.detailPlaceholder || 'Введіть свій варіант', language), labelledBy: labelId, describedBy: hintId })}
          </CustomOptionWrap>
        ) : null}
        {withDetails && chosen === 'Yes' ? (
          <CustomOptionWrap>
            <FollowUpLabel as="label" htmlFor={fieldControlId(`${name}-details`)}>{uiText('Що саме?', language)} <span>{uiText('необовʼязково', language)}</span></FollowUpLabel>
            <FieldControl>
              <Input
                id={fieldControlId(`${name}-details`)}
                value={details}
                placeholder={uiText(roleText.detailPlaceholder || '', language)}
                onChange={e => updateFieldValue(name, e.target.value || 'Yes', field)}
                onBlur={e => saveFieldValue(name, e.target.value.trim() ? e.target.value : 'Yes', field)}
              />
              {details ? renderClearButton(name, field, () => saveFieldValue(name, 'Yes', field)) : null}
            </FieldControl>
          </CustomOptionWrap>
        ) : null}
        {renderFollowUp(name, roleText)}
      </Field>;
    }

    const isTextArea = name === 'moreInfo_main';
    // Форма пропонує лише чинні варіанти (`listOfferedOptions`): дублікати
    // («Карі» й «Коричневі») і «Так/Ні» там, де питають текст чи рівень,
    // лишились у довіднику для вже записаних анкет, а не для вибору.
    const offeredOptions = listOfferedOptions(field.options, val);
    const optionValues = offeredOptions.map(getOptionValue).map(String);
    const hasCustomValue = String(val).trim() !== '' && !optionValues.includes(String(val));
    // «Свій варіант» — лише там, де відповідь не вкладається у варіанти
    // (`CUSTOM_OPTION_FIELDS`), і там, де своє значення вже записане.
    const canUseCustomOption = CUSTOM_OPTION_FIELDS.has(name) || hasCustomValue;
    const customSelected = canUseCustomOption
      && (Boolean(customOptionMode[name]) || hasCustomValue);

    return <Field key={name} data-profile-field={name}>
      {head(offeredOptions.length === 0)}
      {offeredOptions.length > 0 ? (
        <>
          <ChipRow {...groupLabel}>
            {offeredOptions.map(option => {
              const optionValue = getOptionValue(option);
              const selected = String(val) === String(optionValue);
              return renderChoiceChip({
                key: `${name}-${optionValue}`,
                selected,
                label: getOptionLabel(option, language),
                missingField: missing[name],
                onClick: () => commitChoice(name, String(state[name] || '') === String(optionValue) ? '' : optionValue),
              });
            })}
            {canUseCustomOption ? renderChoiceChip({
              key: `${name}-custom-option`,
              selected: customSelected,
              label: uiText('Свій варіант', language),
              onClick: () => {
                setCustomOptionMode(prev => ({ ...prev, [name]: true }));
                if (!customSelected) {
                  updateFieldValue(name, '', field);
                }
              },
            }) : null}
          </ChipRow>
          {canUseCustomOption && customSelected ? (
            <CustomOptionWrap>
              {renderTextControl({ name, field, value: val, placeholder: uiText(roleText.detailPlaceholder || 'Введіть свій варіант', language), labelledBy: labelId, describedBy: hintId })}
            </CustomOptionWrap>
          ) : null}
        </>
      ) : renderTextControl({
        name,
        field,
        value: val,
        placeholder: fieldPlaceholder,
        describedBy: hintId,
        multiline: isTextArea,
        // Кількість пологів — число: цифрова клавіатура замість літер.
        inputMode: name === 'ownKids' ? 'numeric' : undefined,
      })}
    </Field>;
  };

  /*
   * Соцмережі — лише ті, що вже заповнені, полями, а решта — чіпами «Додайте
   * ще:». Чотири-пʼять порожніх полів «username» стояли в кожній анкеті, хоч
   * обовʼязковий із контактів лише телефон, і людина, яка мереж давати не
   * хоче, гортала повз них. Дотик до чіпа відкриває поле й ставить у нього
   * курсор. Відкрите чи колись заповнене поле лишається на місці до кінця
   * сесії (`keepSkippedField`): інакше стерте поле зникало б з-під пальця.
   */
  const renderSocialFields = section => {
    const shown = section.fields.filter(name => keepSkippedField(name));
    const offered = section.fields.filter(name => !shown.includes(name) && fieldsMap.has(name));
    return <>
      {shown.map(renderField)}
      {offered.length ? (
        <AddMoreRow data-testid="social-add-more">
          <span>{uiText(shown.length ? 'Додайте ще:' : 'Додайте, якщо хочете, щоб вас знаходили й там:', language)}</span>
          {offered.map(name => (
            <AddMoreChip key={name} type="button" onClick={() => revealField(name)}>
              <FiPlus size={13} aria-hidden="true" />
              {getFieldLabel(fieldsMap.get(name), language)}
            </AddMoreChip>
          ))}
        </AddMoreRow>
      ) : null}
    </>;
  };

  // Публікаційний мінімум і повнота анкети мають окремі лічильники.
  // Смужка завжди рахує мінімум: останнє обовʼязкове поле не скидає її до
  // частки від усієї анкети. При кількох ролях це мінімум основної анкети.
  const readinessRole = rolesList.length > 1 ? selectedRole : rolesList[0];
  const requiredFields = listRequiredProfileFields(readinessRole, state);
  const missingReadinessFields = listMissingRequiredFields(readinessRole, state);
  const filledStats = { filled: requiredFields.length - missingReadinessFields.length, total: requiredFields.length };
  const filledPct = filledStats.total ? Math.round((filledStats.filled / filledStats.total) * 100) : 0;
  const requiredComplete = filledStats.total > 0 && filledStats.filled === filledStats.total;
  // Соцмережі не впливають на повноту анкети: контакт там можна свідомо не давати.
  const completenessFields = visibleSections
    .filter(section => section.key !== 'social')
    .flatMap(section => section.fields)
    .filter(name => fieldsMap.has(name) || CUSTOM_COMPLETENESS_FIELDS.has(name))
    .filter(name => !COMPLETENESS_SKIPPED_FIELDS.has(name));
  const completeness = {
    filled: completenessFields.filter(isFieldFilled).length,
    total: completenessFields.length,
  };
  const emptyCompletenessFields = completenessFields.filter(name => !isFieldFilled(name) && !NEXT_FIELD_SKIPPED.has(name));
  // Поле, яке вже просить «Щоб опублікувати», «Варто дописати» не повторює.
  const pinnedEmptyFields = ALWAYS_SUGGESTED_FIELDS.filter(name => emptyCompletenessFields.includes(name) && !missingReadinessFields.includes(name));
  const nextEmptyFields = [
    ...pinnedEmptyFields,
    ...(requiredComplete
      ? [
        ...NEXT_FIELD_PRIORITY.filter(name => emptyCompletenessFields.includes(name)),
        ...emptyCompletenessFields.filter(name => !NEXT_FIELD_PRIORITY.includes(name)),
      ].filter(name => !pinnedEmptyFields.includes(name)).slice(0, 3)
      : []),
  ];

  // Прев'ю картки — та сама картка стрічки (`ProfileRow`), зібрана з
  // набраного тут. Зʼявляється, коли набрано бодай щось: порожня картка з
  // ініціалами нічого не показує. Сховані ролі картка не несе, як і в стрічці.
  const isPublished = state.publish === true;
  // Відкрита лише вподобаним: `publish` тут `false`, але анкету видно — колу.
  const isLikedAudience = !isPublished && isLikedAudienceProfile(state);
  const canOfferLikedAudience = canOfferLikedAudiencePublication(rolesList);
  const likedTexts = LIKED_AUDIENCE_TEXTS[resolveLikedAudienceKind(rolesList)];
  // Посилання — лише на особисту анкету (`listShareableProfileRoles`): картка
  // агенції — це програми, а під них знімку потрібна власна перевірка.
  const canShareByLink = !isAdminEditor && Boolean(userId) && !profileLoading
    && listShareableProfileRoles({ role: rolesList }, selectedRole).length > 0;
  // Скільки способів показати анкету має ця людина: стрічка завжди, коло
  // вподобаних і посилання — не в кожної ролі. Один спосіб — і блок лишається
  // простим: кнопка без назв і пояснень.
  // Адмінові з «Як бачить користувач» — лише стрічка: коло вподобаних і
  // посилання веде сама власниця.
  // Донорці й СМ — ще й «Не публікувати»: програми вони дивляться без анкети.
  const canStayPrivate = !isAdminEditor && Boolean(personRole);
  const hideUnconfirmed = hideFailed && isPrivateProfile(state);
  const isPrivate = isPrivateProfile(state) && !hideFailed && shareCount === 0;
  const visibilityWayCount = isAdminEditor ? 1 : 1 + (canOfferLikedAudience ? 1 : 0) + (canShareByLink ? 1 : 0) + (canStayPrivate ? 1 : 0);
  // Скільки анкет справді в стрічці — для підсумку над рядками «Публікації».
  const publishedRoleCount = isPublished || isLikedAudience
    ? (rolesList.length ? rolesList.filter(role => !hiddenRoles.includes(role)).length : 1)
    : 0;
  // Перелік того, чого бракує до публікації, рахується з того самого правила,
  // що й перевірка на кнопці (`listMissingRequiredFields`).
  const awaitingPublication = publishedRoleCount === 0 && !isLikedAudience;
  // При кількох ролях анкети публікуються окремо, тож «бракує» — це те, що
  // тримає основну анкету, і нічого, коли хоч одну вже можна опублікувати.
  // Спільний перелік усіх ролей тут був, і агенція, яка ще й СМ, бачила під
  // готовою агентською анкетою вимогу заповнити зріст і групу крові.
  const missingPublishFields = (() => {
    if (!awaitingPublication) return [];
    if (rolesList.length < 2) return missingReadinessFields;
    const byRole = rolesList.map(role => listMissingRequiredFields(role, state));
    if (byRole.some(list => list.length === 0)) return [];
    return byRole[rolesList.indexOf(selectedRole)] || byRole[0];
  })();
  const feedPublishLabel = missingReadinessFields.length ? 'Заповнити обовʼязкові поля' : 'Опублікувати у стрічці';
  const dockNavigatesToPublication = missingPublishFields.length > 0 || rolesList.length > 1;
  const dockActionLabel = missingPublishFields.length
    ? 'Показати поля'
    : (dockNavigatesToPublication ? 'Публікація' : 'Опублікувати у стрічці');
  const scrollToPublishCard = () => scrollToSection('publish', { focus: true });
  // Поки сам блок «Публікація» на екрані, панель лише повторює його кнопку.
  // Під «Публікацією» стоїть ще «Поділитися анкетою», і низ сторінки тепер
  // він: панель, що ховалась лише біля «Публікації», лягала на кнопку
  // «Створити посилання». Тож ховається вона біля будь-якого з двох блоків.
  const [publishCardInView, setPublishCardInView] = useState(false);
  useEffect(() => {
    const nodes = [sectionRefs.current.publish, sectionRefs.current.share].filter(Boolean);
    if (!nodes.length || typeof IntersectionObserver === 'undefined') return undefined;
    const visible = new Set();
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => (entry.isIntersecting ? visible.add(entry.target) : visible.delete(entry.target)));
      setPublishCardInView(visible.size > 0);
    });
    nodes.forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, []);
  const publishFromDock = () => {
    if (dockNavigatesToPublication) {
      scrollToPublishCard();
      return;
    }
    if (rolesList[0]) publishRole(rolesList[0]);
    else publishProfile();
  };
  // Лише основна роль: дві ролі поруч із назвою витискали статус на два
  // рядки, а «⋮» — за край екрана. Усі ролі людина бачить у «Хто ви».
  // Кандидатка, що ще не обрала роль, не має її й у шапці: «Донор ооцитів»
  // за замовчуванням читався б як уже зроблений вибір.
  const brandTagline = candidateGuest && !candidateRole
    ? ''
    : uiText(MY_PROFILE_ROLE_OPTIONS.find(option => option.value === selectedRole)?.label || '', language);
  // Основна роль першою — як у шапці й у порядку анкет нижче.
  const previewRoles = [selectedRole, ...rolesList.filter(role => role !== selectedRole)]
    .filter(role => rolesList.includes(role) && !hiddenRoles.includes(role));
  const showCardPreview = filledStats.filled >= 2 || (Array.isArray(state.photos) && state.photos.length > 0);
  const previewCards = previewRoles.map(role => {
    const previewDraft = {
      ...state,
      userId: `${programsOwnerId || 'my-profile-preview'}-${role}`,
      userRole: role,
      role,
      photos: Array.isArray(state.photos) ? state.photos : [],
    };
    return {
      role,
      label: MY_PROFILE_ROLE_OPTIONS.find(option => option.value === role)?.label || role,
      // Картка стрічки плюс уся набрана анкета: читач, якому анкету відкрито
      // (вона в стрічці), бачить у рядку й контакти, і розгорнуті розділи.
      // Сама проєкція `matchingCards` їх не несе — і прев'ю, зібране лише з
      // неї, показувало картку без контактів і без «Детальніше», тобто
      // меншою, ніж її побачать насправді.
      card: {
        ...previewDraft,
        ...expandMatchingCard(
          previewDraft.userId,
          buildMatchingCardProjection(previewDraft.userId, previewDraft),
        ),
        // Повна група крові лежить у картці лише опублікованої анкети
        // (`resolveCardBlood`), тож проєкція неопублікованої давала самий
        // резус: прев'ю казало «Rh+», а читачі після публікації бачать «A+».
        // Прев'ю показує картку такою, якою вона стане.
        blood: previewDraft.blood,
        // Програми належать лише організаційним карткам, а не сусідній ролі.
        programs: role === programsRole && ownVisiblePrograms.length ? ownPrograms : null,
      },
    };
  });

  // Кандидатці до реєстрації червоний статус «не увійшли» нічого не дає:
  // єдиний крок і так перед очима.
  const publishStatusBadge = candidateGuest ? null : (
    <StatusBadge
      ref={statusBadgeRef}
      aria-controls={sectionAnchorId(isProfileAccessConfirmed ? 'publish' : 'auth')}
      type="button"
      $clickable
      $published={state.publish === true || isLikedAudience}
      $error={!isProfileAccessConfirmed}
      $restricted={isProfileAccessConfirmed && isLikedAudience}
      onClick={handleAuthBadgeClick}
    >
      {isProfileAccessConfirmed && isLikedAudience ? <FaLock size={9} aria-hidden="true" /> : '●'} {isProfileAccessConfirmed
        ? uiText(state.publish === true ? 'Опублікована' : (isLikedAudience ? 'Лише обраним' : 'Не опублікована'), language)
        : uiText('Логін не відбувся', language)}
    </StatusBadge>
  );

  // Крок входу гостя: на звичайній анкеті він угорі, а на посиланні для
  // кандидаток (`candidate`) — у кінці, після самої анкети.
  const guestAuthCard = !isProfileAccessConfirmed ? (
  <AuthCard id={sectionAnchorId('auth')} ref={node => { sectionRefs.current.auth = node; }}>
        <Header>
          <SectionHeading tabIndex={-1} data-section-heading>{uiText(candidate ? 'Вхід до анкети' : 'Доступ до анкети', language)}</SectionHeading>
        </Header>
        <FieldGroup>
          {/* Кандидатці — одне пояснення, навіщо вхід, і три рівні способи:
              Telegram, Google, пошта з паролем. Зберегти анкету можна й
              кнопкою внизу, якщо «Продовжити» тут не натиснули. */}
          {candidate ? (
            <Field>
              <AuthIntro data-testid="candidate-auth-why">
                Вхід потрібен, щоб потім виправити чи видалити свою анкету. Оберіть зручний спосіб.
              </AuthIntro>
              <CandidateMethods>
                {candidateTelegramNonce ? (
                  <CandidateMethodButton
                    as="a"
                    href={buildTelegramLoginLink(candidateTelegramNonce)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleCandidateTelegram}
                    data-testid="candidate-telegram"
                  >
                    <FaTelegramPlane size={18} color="#229ED9" aria-hidden="true" />
                    Увійти через Telegram
                  </CandidateMethodButton>
                ) : null}
                <CandidateMethodButton type="button" onClick={handleCandidateGoogle} disabled={authSubmitting} data-testid="candidate-google">
                  <FcGoogle size={18} aria-hidden="true" />
                  Увійти через Google
                </CandidateMethodButton>
              </CandidateMethods>
              <CandidateOrEmail>або поштою й паролем</CandidateOrEmail>
            </Field>
          ) : (
          <Field>
            <AuthIntro>
              Введіть email і пароль, щоб продовжити заповнення анкети. Якщо акаунт уже існує — ми виконаємо вхід, якщо ні — створимо профіль донора.
            </AuthIntro>
          </Field>
          )}
          <AuthField $missing={missing.email}>
            <HighlightableLabel as="label" htmlFor={fieldControlId('email')} $active={authHintStep === 'email'}>Email</HighlightableLabel>
            <FieldControl>
              <Input
                id={fieldControlId('email')}
                type="email"
                name="email"
                value={state.email || ''}
                placeholder={uiText('Введіть емейл', language)}
                autoComplete="email"
                onChange={e => {
                  const value = e.target.value;
                  editedFieldsRef.current.add('email');
                  setMissing(prev => ({ ...prev, email: false }));
                  setState(prevState => {
                    const nextState = { ...prevState, email: value };
                    stateRef.current = nextState;
                    return nextState;
                  });
                }}
              />
              {state.email ? (
                <ClearFieldButton
                  type="button"
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => {
                    editedFieldsRef.current.add('email');
                    setState(prevState => {
                      const nextState = { ...prevState, email: '' };
                      stateRef.current = nextState;
                      return nextState;
                    });
                  }}
                  aria-label={uiText('Очистити email', language)}
                >
                  <FiX size={16} />
                </ClearFieldButton>
              ) : null}
            </FieldControl>
          </AuthField>
          <AuthField $missing={missing.password}>
            <HighlightableLabel as="label" htmlFor={fieldControlId('password')} $active={authHintStep === 'password'}>{uiText('Пароль', language)}</HighlightableLabel>
            <FieldControl>
              <Input
                id={fieldControlId('password')}
                type={showPassword ? 'text' : 'password'}
                name="password"
                value={state.password || ''}
                placeholder={uiText('Придумайте / введіть пароль', language)}
                autoComplete="new-password"
                onChange={e => {
                  const value = e.target.value;
                  setMissing(prev => ({ ...prev, password: false }));
                  setState(prevState => {
                    const nextState = { ...prevState, password: value };
                    stateRef.current = nextState;
                    return nextState;
                  });
                }}
              />
              <PasswordToggleButton type="button" onClick={() => setShowPassword(prev => !prev)} aria-label={uiText(showPassword ? 'Приховати пароль' : 'Показати пароль', language)}>
                {showPassword ? <FaEyeSlash /> : <FaEye />}
              </PasswordToggleButton>
            </FieldControl>
          </AuthField>
          <TermsRow $missing={missing.terms} $active={authHintStep === 'terms'}>
            <TermsCheckbox
              id="my-profile-terms"
              type="checkbox"
              checked={hasAgreed}
              $missing={missing.terms}
              $active={authHintStep === 'terms'}
              onChange={e => {
                setHasAgreed(e.target.checked);
                setMissing(prev => ({ ...prev, terms: false }));
              }}
            />
            <TermsText>
              <label htmlFor="my-profile-terms">{uiText('Я підтверджую згоду з умовами програми. ', language)}</label>
              {/* Умови — у новій вкладці: перехід у цій вкладці знімав галочку згоди й
                  стирав пароль (пароль на пристрій не пишеться навмисно), і після
                  «Назад» людина мусила погоджуватись і вводити його знову. */}
              <TermsButton as="a" href="/policy" target="_blank" rel="noopener noreferrer" data-testid="my-profile-terms-link">{uiText('Умови', language)}</TermsButton>
            </TermsText>
          </TermsRow>
          {candidate ? (
            <AuthActionButton type="button" onClick={handleAuthConfirm} disabled={authSubmitting} data-testid="candidate-continue">
              {authSubmitting ? 'Зачекайте…' : 'Продовжити'}
            </AuthActionButton>
          ) : (
            <AuthActionButton type="button" $active={authHintStep === 'submit'} onClick={handleAuthConfirm} disabled={authSubmitting} data-testid="my-profile-auth-submit">{uiText('Підтвердити і продовжити', language)}</AuthActionButton>
          )}
        </FieldGroup>
      </AuthCard>
  ) : null;

  // Вибір ролі на посиланні для кандидаток: дві відповіді замість пʼяти чипів
  // «Хто ви» і без питання «замінити чи додати» — анкети ще немає.
  const candidateRoleCard = (
    <CandidateRoleCard data-testid="candidate-role-card" ref={roleCardRef}>
      <RoleCardTitle as="h2" id="candidate-role-title">{uiText('Ким ви хочете стати?', language)}</RoleCardTitle>
      <CandidateRoleHint>{uiText('Від відповіді залежить, які питання покаже анкета.', language)}</CandidateRoleHint>
      <CandidateRoleGrid role="radiogroup" aria-labelledby="candidate-role-title">
        {CANDIDATE_ANKETA_ROLES.map(role => (
          <CandidateRoleOption
            key={role}
            type="button"
            role="radio"
            aria-checked={candidateRole === role}
            $active={candidateRole === role}
            data-testid={`candidate-role-${role}`}
            data-missing={missing.candidateRole ? 'true' : undefined}
            onClick={() => chooseCandidateRole(role)}
          >
            {candidateRole === role ? <FaCheck size={13} aria-hidden="true" /> : null}
            {uiText(MY_PROFILE_ROLE_OPTIONS.find(option => option.value === role)?.label || role, language)}
          </CandidateRoleOption>
        ))}
      </CandidateRoleGrid>
    </CandidateRoleCard>
  );

  // Одна кнопка внизу анкети: створює акаунт (або входить у наявний) і
  // зберігає все набране. Чого бракує для входу — нагадує сама.
  const candidateSaveCard = (
    <CandidateRoleCard as="div" data-testid="candidate-save-card">
      <AuthActionButton type="button" onClick={handleAuthConfirm} disabled={authSubmitting} data-testid="my-profile-auth-submit">
        {authSubmitting ? 'Зачекайте…' : 'Зберегти анкету'}
      </AuthActionButton>
    </CandidateRoleCard>
  );

  const candidateExistingDialog = candidateExistingEmail ? (
    <CandidateDialogBackdrop onClick={() => setCandidateExistingEmail('')}>
      <CandidateDialog
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="candidate-existing-title"
        data-testid="candidate-existing-dialog"
        onClick={event => event.stopPropagation()}
        onKeyDown={event => { if (event.key === 'Escape') setCandidateExistingEmail(''); }}
      >
        <h2 id="candidate-existing-title">Анкета з цією поштою вже є</h2>
        <p>
          З поштою <b>{candidateExistingEmail}</b> уже зареєстровано анкету, але пароль не підійшов.
          Введіть пароль від неї ще раз — і анкета відкриється. Якщо пароль забули, надішлемо лист, щоб задати новий.
        </p>
        <CandidateDialogActions>
          <AuthActionButton
            type="button"
            autoFocus
            onClick={() => {
              setCandidateExistingEmail('');
              document.getElementById(fieldControlId('password'))?.focus();
            }}
          >
            Ввести пароль ще раз
          </AuthActionButton>
          <TermsButton type="button" data-testid="candidate-existing-reset" onClick={sendCandidatePasswordReset}>
            Забули пароль? Надіслати лист
          </TermsButton>
        </CandidateDialogActions>
      </CandidateDialog>
    </CandidateDialogBackdrop>
  ) : null;

  const sectionNavigation = (
      <SectionNavigation aria-label={uiText('Розділи анкети', language)}>
        <Tabs ref={tabsRef} onScroll={updateSectionOverflow}>
          {navSections.map(s => {
            const info = s.key === 'photo'
              ? { complete: Array.isArray(state.photos) && state.photos.length > 0 }
              : sectionProgress[s.key] || {};
            return <Tab
              key={s.key}
              ref={node => { tabRefs.current[s.key] = node; }}
              $active={activeTab === s.key}
              $complete={Boolean(info.complete)}
              aria-current={activeTab === s.key ? 'location' : undefined}
              aria-controls={sectionAnchorId(s.key)}
              type="button"
              onClick={event => scrollToSection(s.key, { focus: event.detail === 0 })}
            >
              {stripSectionEmoji(uiText(s.title, language))}
              {info.complete ? <FaCheck size={11} aria-hidden="true" /> : null}
            </Tab>;
          })}
        </Tabs>
      </SectionNavigation>
  );

  const profileSections = candidateGuest && !candidateRole ? null : visibleSections.map(section => {
      if (adminProfile?.isDraft && section.custom === 'programs') return null;
      const SectionCard = !isProfileAccessConfirmed && section.key === firstSectionKey ? FirstContentCard : Card;
      const anketaLabel = section.anketaRole
        ? MY_PROFILE_ROLE_OPTIONS.find(option => option.value === section.anketaRole)?.label || section.anketaRole
        : '';
      return (
      <React.Fragment key={section.key}>
      {anketaLabel ? (
        <AnketaDivider $hidden={hiddenRoles.includes(section.anketaRole)}>
          <small>{uiText('Анкета', language)}</small>
          <b>{uiText(anketaLabel, language)}</b>
          {hiddenRoles.includes(section.anketaRole) ? <span>{uiText('сховано — у стрічці її не видно', language)}</span> : null}
        </AnketaDivider>
      ) : null}
      <SectionCard id={sectionAnchorId(section.key)} ref={node => { sectionRefs.current[section.key] = node; }}>
        <Header>
          <SectionHeading tabIndex={-1} data-section-heading>{stripSectionEmoji(uiText(section.title, language))}</SectionHeading>
          <div style={{ marginLeft: 'auto', fontSize: 12, color: sectionProgress[section.key]?.complete ? 'var(--km-success-text)' : 'var(--muted)', background: sectionProgress[section.key]?.complete ? 'var(--km-success-bg)' : 'var(--border)', padding: '2px 8px', borderRadius: 99 }}>
            {/* Програми — це записи, а не поле: «1/1» при трьох програмах
                казав лише, що поле «programs» не порожнє. Тут — скільки їх. */}
            {section.custom === 'programs'
              ? ownProgramsCount
              : `${sectionProgress[section.key]?.filled || 0}/${sectionProgress[section.key]?.total || section.fields.length}`}
          </div>
        </Header>
        <FieldGroup data-profile-field={section.custom === 'programs' ? 'programs' : undefined}>
          {section.custom === 'programs' ? (
            isAdminEditor && !adminPrograms ? (
              <p role={adminProgramsError ? 'alert' : 'status'}>
                {uiText(adminProgramsError ? 'Не вдалося завантажити програми' : 'Завантажуємо програми…', language)}
              </p>
            ) : <ProgramsEditor
              programs={ownPrograms}
              onSave={saveOwnPrograms}
              language={language}
              rates={programRates}
              suggestions={programTermSuggestions}
              profilePublished={state.publish === true || isLikedAudience}
              profileSharedWithLiked={isLikedAudience}
              onEditingChange={setEditingProgram}
              optional={programsRole === 'ip'}
            />
          ) : null}
          {section.custom === 'parents' ? <ParentProfileFields state={state} onCommit={saveRoleField} language={language} showProgramLocation={showParentProgramLocation} /> : null}
          {section.custom && section.extraFields?.length ? section.extraFields.map(renderField) : null}
          {!section.custom && section.key === 'social' ? renderSocialFields(section) : null}
          {!section.custom && section.key !== 'social' ? section.fields.map(renderField) : null}
        </FieldGroup>
      </SectionCard>
      </React.Fragment>
      );
    });

  // Блок «Публікація» — спільний для «Мого профілю» й адмінського «Як бачить
  // користувач»; власницькі частини (коло вподобаних, посилання, очищення,
  // способи входу) адмінові не показуються (`isAdminEditor`).
  const publishCard = (
    <SubmitWrap id={sectionAnchorId('publish')} ref={node => { sectionRefs.current.publish = node; }} data-testid="publish-card">
      <PublishHead>
        <SectionHeading tabIndex={-1} data-section-heading>{uiText('Публікація', language)}</SectionHeading>
        <span data-testid="publish-status">
          {uiText(isLikedAudience
            ? 'Анкету бачать лише ті, кого ви вподобали. Для решти її немає ні в стрічці, ні в пошуку'
            : publishedRoleCount > 0
              ? 'Анкету бачать у стрічці. Приховати її можна будь-коли'
              : shareCount > 0
                ? 'Анкети немає ні в стрічці, ні в пошуку — її бачать лише ті, кому ви надіслали посилання'
                : isPrivate
                  ? 'Анкету сховано: її немає ні в стрічці, ні в пошуку'
                : visibilityWayCount > 1
                  ? 'Анкети поки немає в стрічці. Перегляньте її й оберіть, хто її бачитиме'
                  : 'Анкету поки не видно в стрічці. Опублікуйте, коли будете готові', language)}
        </span>
      </PublishHead>
      {/* Перегляд — перед рішенням: спершу подивитись, як анкету побачать,
          і лише тоді обирати, кому її показати. Прев'ю — один блок з
          перемикачем ролей, а не по повній картці на роль. */}
      {/* Адмінові прев'ю вже відкрите вгорі сторінки. */}
      {showCardPreview && previewCards.length && !isAdminEditor ? (
        <MyProfileCardPreview
          previews={previewCards}
          language={language}
          rates={programRates}
          displayCurrency={programDisplayCurrency}
          onDisplayCurrencyChange={setProgramDisplayCurrency}
        />
      ) : null}
      {missingPublishFields.length ? (
        <PublishMissing data-testid="publish-missing">
          <span>{uiText('Щоб опублікувати, бракує полів: {count}', language, { count: missingPublishFields.length })}</span>
          <PublishMissingList>
            {missingPublishFields.map(fieldName => (
              <PublishMissingChip
                key={fieldName}
                type="button"
                onClick={event => scrollToField(fieldName, event)}
              >
                {resolveRequiredFieldLabel(fieldName)}
              </PublishMissingChip>
            ))}
          </PublishMissingList>
        </PublishMissing>
      ) : null}
      {/* «Варто дописати» — поруч із публікацією, а не в липкій шапці: на
          телефоні чотири чіпи там забирали третину екрана над кожним полем,
          і на саму анкету лишалась половина висоти. */}
      {nextEmptyFields.length && !editingProgram ? (
        <NextFieldsRow data-testid="profile-next-fields">
          <span>{uiText('Варто дописати:', language)}</span>
          {nextEmptyFields.map(name => (
            <NextFieldChip key={name} type="button" onClick={event => scrollToField(name, event)}>
              {resolveRequiredFieldLabel(name)}
            </NextFieldChip>
          ))}
        </NextFieldsRow>
      ) : null}
      {hideUnconfirmed ? (
        <PublishMissing role="alert" data-testid="publish-hide-failed">
          <span>{uiText('Не вдалося підтвердити, що анкету сховано: її ще можуть бачити.', language)}</span>
          <PublishMissingList>
            <PublishMissingChip type="button" onClick={hideProfile}>{uiText('Спробувати ще раз', language)}</PublishMissingChip>
          </PublishMissingList>
        </PublishMissing>
      ) : null}
      {visibilityWayCount > 1 ? (
        <WaysTitle>{uiText('Хто бачитиме анкету', language)}</WaysTitle>
      ) : null}
      <WayCard $plain={visibilityWayCount < 2} $current={visibilityWayCount > 1 && publishedRoleCount > 0 && !isLikedAudience} data-testid="publish-way-feed">
        {visibilityWayCount > 1 ? (
          <>
            <WayHead>
              <b>{uiText('Усі в стрічці', language)}</b>
              {publishedRoleCount > 0 && !isLikedAudience ? <WayTag $current>{uiText('Зараз так', language)}</WayTag> : null}
            </WayHead>
            <WayText>{uiText(likedTexts === LIKED_AUDIENCE_TEXTS.organisation
              ? 'Анкету й програми знаходять у стрічці й пошуку всі, хто увійшов у KnowMe. Так звернень найбільше.'
              : 'Анкету знаходять у стрічці й пошуку агенції, клініки й біологічні батьки. Так пропозицій найбільше.', language)}</WayText>
          </>
        ) : null}
      {rolesList.length > 1 ? (
        <RoleActionList>
          {rolesList.map(role => {
            const label = MY_PROFILE_ANKETA_LABELS[role]
              || MY_PROFILE_ROLE_OPTIONS.find(option => option.value === role)?.label
              || role;
            const rolePublished = (isPublished || isLikedAudience) && !hiddenRoles.includes(role);
            const roleNeedsFields = !rolePublished && listMissingRequiredFields(role, state).length > 0;
            return (
              <RoleActionRow key={role} data-testid={`publish-role-${role}`}>
                <RoleActionMeta>
                  <b>{uiText(label, language)}</b>
                  {rolePublished ? (
                    <RolePublishStatus>{uiText(isLikedAudience ? 'Лише обраним' : 'У стрічці', language)}</RolePublishStatus>
                  ) : null}
                </RoleActionMeta>
                <RoleActionPair $primary={!rolePublished && !roleNeedsFields}>
                  {rolePublished ? (
                    <RolePairMainBtn type="button" onClick={() => unpublishRole(role)}>
                      {uiText('Приховати', language)}
                    </RolePairMainBtn>
                  ) : (
                    <RolePairMainBtn type="button" onClick={() => publishRole(role)}>
                      {uiText(roleNeedsFields ? 'Заповнити поля' : 'Опублікувати', language)}
                    </RolePairMainBtn>
                  )}
                </RoleActionPair>
              </RoleActionRow>
            );
          })}
        </RoleActionList>
      ) : (
        // Одна анкета — одна кнопка. З роллю дія та сама, що й у рядку ролі
        // (`publishRole`/`unpublishRole`); анкета без ролі —
        // `publishProfile`/`hideProfile`.
        <PublishSingleAction data-testid={rolesList[0] ? `publish-role-${rolesList[0]}` : undefined}>
              {rolesList[0] ? (
                isLikedAudience ? (
                  <SubmitBtn type="button" $muted={missingReadinessFields.length > 0} onClick={() => publishRole(rolesList[0])}>
                    {uiText(missingReadinessFields.length ? 'Заповнити обовʼязкові поля' : 'Опублікувати для всіх', language)}
                  </SubmitBtn>
                ) : publishedRoleCount > 0 ? (
                  <UnpublishBtn type="button" onClick={() => unpublishRole(rolesList[0])}>{uiText('Приховати анкету', language)}</UnpublishBtn>
                ) : (
                  <SubmitBtn type="button" $muted={missingReadinessFields.length > 0} onClick={() => publishRole(rolesList[0])}>
                    {uiText(feedPublishLabel, language)}
                  </SubmitBtn>
                )
              ) : isPublished ? (
                <UnpublishBtn type="button" onClick={hideProfile}>{uiText('Зняти з публікації', language)}</UnpublishBtn>
              ) : (
                <SubmitBtn type="button" $muted={missingReadinessFields.length > 0} onClick={publishProfile}>
                  {uiText(feedPublishLabel, language)}
                </SubmitBtn>
              )}
        </PublishSingleAction>
      )}
        {isLikedAudience && rolesList.length > 1 ? (
          <LikedAudienceBtn type="button" onClick={publishProfile}>{uiText('Опублікувати для всіх', language)}</LikedAudienceBtn>
        ) : null}
      </WayCard>
      {canOfferLikedAudience && !isAdminEditor ? (
        <WayCard $current={isLikedAudience} data-testid="publish-liked-audience">
          <WayHead>
            <b>{uiText('Лише ті, кого ви вподобали', language)}</b>
            {isLikedAudience ? <WayTag $current>{uiText('Зараз так', language)}</WayTag> : null}
          </WayHead>
          {isLikedAudience ? (
            <WayText>
              {likedAudienceCount === 0
                ? uiText(likedTexts.nobodyYet, language)
                : likedAudienceCount > 0
                  ? uiText('Зараз анкету бачать: {count}. Знімете вподобання — і для них вона одразу закриється.', language, { count: likedAudienceCount })
                  : uiText(likedTexts.howTo, language)}
            </WayText>
          ) : (
            <WayText>{uiText(likedTexts.offer, language)}</WayText>
          )}
          <WayText $muted>{uiText(likedTexts.caveat, language)}</WayText>
          {isLikedAudience ? (
            <LikedAudienceBtn type="button" onClick={hideProfile}>{uiText('Приховати анкету', language)}</LikedAudienceBtn>
          ) : (
            <LikedAudienceBtn type="button" onClick={requestLikedAudiencePublication}>
              {uiText(isPublished ? likedTexts.restrictButton : likedTexts.publishButton, language)}
            </LikedAudienceBtn>
          )}
        </WayCard>
      ) : null}
      {/* Посилання — третій спосіб показу, і найанонімніший: анкети немає ні
          в стрічці, ні в пошуку, а бачить її лише той, кому власниця сама
          надішле посилання. Стояв він окремою карткою «Поділитися анкетою»
          під «Публікацією», і читався як ще одна функція, а не як відповідь
          на те саме питання. Лише над прочитаною анкетою (`userId` ставить
          вдале читання): над локальною чернеткою після збою знімок оновився б
          чужим станом. */}
      {canShareByLink ? (
        <WayCard $current={shareCount > 0 && publishedRoleCount === 0} ref={node => { sectionRefs.current.share = node; }} data-testid="publish-way-link">
          <WayHead>
            <b>{uiText('Лише за посиланням', language)}</b>
            {shareCount > 0 && publishedRoleCount === 0
              ? <WayTag $current>{uiText('Зараз так', language)}</WayTag>
              : canStayPrivate ? null : <WayTag>{uiText('Найбільше анонімності', language)}</WayTag>}
          </WayHead>
          <WayText>{uiText('Анкети немає ні в стрічці, ні в пошуку. Ви самі надсилаєте посилання тим, кому бажаєте, — акаунт у KnowMe їм не потрібен. Що видно за посиланням, вирішуєте ви, а відкликати його можна будь-коли.', language)}</WayText>
          {publishedRoleCount > 0 && !isLikedAudience ? (
            <WayText $muted>{uiText('Зараз анкета ще й у стрічці. Щоб її бачили лише за посиланням, приховайте її.', language)}</WayText>
          ) : null}
          <MyProfileShare
            ref={shareBlockRef}
            uid={userId}
            getProfile={getShareProfile}
            profile={state}
            roles={rolesList}
            selectedRole={selectedRole}
            language={language}
            embedded
            onSharesChange={setShareCount}
            onFillField={scrollToField}
          />
        </WayCard>
      ) : null}
      {/* Четвертий рівень: анкети немає ніде, а сервіс однаково корисний.
          Обовʼязкових полів тут немає — публікувати нічого. */}
      {canStayPrivate ? (
        <WayCard $current={isPrivate} data-testid="publish-way-private">
          <WayHead>
            <b>{uiText('Не публікувати', language)}</b>
            {isPrivate
              ? <WayTag $current>{uiText('Зараз так', language)}</WayTag>
              : <WayTag>{uiText('Найбільше анонімності', language)}</WayTag>}
          </WayHead>
          <WayText>{uiText('Публікувати анкету не обовʼязково: її не буде ні в стрічці, ні в пошуку. Ви дивитесь програми, які вам підходять, і самі пишете агенціям, що їх опублікували.', language)}</WayText>
          <WayText $muted>{uiText('Агенції не зможуть знайти вас і написати першими.', language)}</WayText>
          {shareCount > 0 ? (
            <WayText $muted>{uiText('Створені посилання на анкету діють, доки ви їх не відкличете.', language)}</WayText>
          ) : null}
          {/* Анкету, якої ще не публікували, пошук за іменем показує, тож і
              тут потрібен сам вибір, а не лише «нічого не опубліковано». */}
          {hideUnconfirmed ? null : !isPrivateProfile(state) ? (
            <LikedAudienceBtn type="button" onClick={hideProfile}>{uiText('Не публікувати', language)}</LikedAudienceBtn>
          ) : (
            <LikedAudienceBtn type="button" onClick={() => { writeStoredFeedTab('programs'); navigate('/matching'); }}>{uiText('Подивитися програми', language)}</LikedAudienceBtn>
          )}
        </WayCard>
      ) : null}
      {isProfileAccessConfirmed && !isAdminEditor ? (
        <ClearAnketaList data-testid="publish-clear-list">
          {rolesList.length > 1 ? rolesList.map(role => (
            <ClearAnketaBtn
              key={role}
              type="button"
              data-testid={`publish-clear-role-${role}`}
              onClick={() => { setClearRoleTarget(role); setShowInfoModal('delConfirm'); }}
            >
              <FiTrash2 size={16} aria-hidden="true" />
              {uiText('Очистити дані: {role}', language, {
                role: uiText(MY_PROFILE_ROLE_OPTIONS.find(option => option.value === role)?.label || role, language),
              })}
            </ClearAnketaBtn>
          )) : (
            <ClearAnketaBtn
              type="button"
              data-testid="publish-clear-profile"
              onClick={() => { setClearRoleTarget(''); setShowInfoModal('delConfirm'); }}
            >
              <FiTrash2 size={16} aria-hidden="true" />
              {uiText('Очистити анкету', language)}
            </ClearAnketaBtn>
          )}
        </ClearAnketaList>
      ) : null}
      {/* Способи входу: Telegram, Google і пошта відкривають один акаунт.
          Без привʼязки вхід новим способом заводив другий акаунт із
          порожньою анкетою; спосіб, що вже відкриває інший акаунт, зливає
          той акаунт у цей (`functions/accountMerge.js`). Після злиття
          сторінка перечитується: долиті поля прийшли з сервера. */}
      {isProfileAccessConfirmed && !isAdminEditor ? <TelegramLinkCard auth={auth} language={language} onMerged={handleAccountMerged} /> : null}
      {isProfileAccessConfirmed && !isAdminEditor ? <SignInMethodsCard auth={auth} language={language} onMerged={handleAccountMerged} /> : null}
    </SubmitWrap>
  );

  if (adminProfile) {
    return (
      <Page
        as="section"
        ref={pageRef}
        aria-label={uiText('Редагувати анкету', language)}
        onFocus={keepFocusedControlVisible}
        style={{ '--km-sticky-offset': `calc(var(--km-top-nav-h, 0px) + ${stickyHeight}px)` }}
      >
        <StickyProgress ref={stickyProgressRef}>{sectionNavigation}</StickyProgress>
        <MyProfileCardPreview
          previews={previewCards}
          language={language}
          rates={programRates}
          displayCurrency={programDisplayCurrency}
          onDisplayCurrencyChange={setProgramDisplayCurrency}
          initiallyOpen
          closedLabel="Переглянути анкету"
        />
        {profileSections}
        {/* Чернетка — ще не анкета: публікувати нічого. */}
        {adminProfile.isDraft ? null : publishCard}
      </Page>
    );
  }

  // Липке редактора програм стає під липкою смугою прогресу, а та — під липким
  // рядком навігації телефона (`--km-top-nav-h`).
  // Поки анкета їде, сторінка змонтована, але невидима (`visibility`, а не
  // ранній `return`): її ефекти міряють липку смугу й стежать за розділами, і
  // з порожніми refs вони б уже не перепідʼєднались.
  return <>
  {profileLoading ? <ProfileLoadingOverlay><ScreenLoading /></ProfileLoadingOverlay> : null}
  <Page
    ref={pageRef}
    aria-label={uiText('Мій профіль', language)}
    onFocus={keepFocusedControlVisible}
    aria-busy={profileLoading || undefined}
    style={{
      '--km-sticky-offset': `calc(var(--km-top-nav-h, 0px) + ${stickyHeight}px)`,
      ...(profileLoading ? { visibility: 'hidden' } : null),
    }}
  >
    <HeaderPanel>
      {/* На телефоні роль і статус стоять у рядку навігації замість назви
          «Мій профіль» (`usePrimaryNavigationHeaderTarget`), а лого — у меню
          «⋮»: окремий рядок «KnowMe | роль | статус» під навігацією займав
          місце, а назва екрана повторювала підсвічену вкладку внизу. */}
      {navHeaderTarget && profileLoading ? null : navHeaderTarget ? createPortal(
        <NavProfileStatus>
          <NavProfileRole title={brandTagline}>{brandTagline}</NavProfileRole>
          {publishStatusBadge}
        </NavProfileStatus>,
        navHeaderTarget,
      ) : (
        <Topbar>
          {/* Поруч із назвою — ролі людини її мовою. Тут стояло англійське
              «Egg donor» за замовчуванням — і в агенції теж. */}
          <TopbarBrand><KnowMeBrand tagline={brandTagline} /></TopbarBrand>
          <TopbarRole>{brandTagline}</TopbarRole>
          <TopbarActions>
            {publishStatusBadge}
          </TopbarActions>
        </Topbar>
      )}
      {isProfileAccessConfirmed && isLikedAudience ? (
        <LikedAudienceChip type="button" data-testid="liked-audience-chip" onClick={handleAuthBadgeClick}>
          <LikedAudienceChipIcon aria-hidden="true"><FaLock size={13} /></LikedAudienceChipIcon>
          <LikedAudienceChipText>
            <b>{uiText('Анкету бачать лише обрані', language)}</b>
            <span>
              {likedAudienceCount === 0
                ? uiText(likedTexts.chipNobody, language)
                : likedAudienceCount > 0
                  ? uiText(likedTexts.chipCount, language, { count: likedAudienceCount })
                  : uiText(likedTexts.chipGeneric, language)}
            </span>
          </LikedAudienceChipText>
          <FiChevronRight size={18} aria-label={uiText('Змінити, хто бачить анкету', language)} />
        </LikedAudienceChip>
      ) : null}
    </HeaderPanel>

    {/* Поки кандидатка не зареєструвалась, смуга прогресу й вкладки говорили
        б про анкету, якої ще немає. Панель лишається змонтованою (її міряє
        `ResizeObserver`), лише невидимою. */}
    <StickyProgress ref={stickyProgressRef} $compact={editingProgram} style={candidateGuest && !candidateRole ? { display: 'none' } : undefined}>
      <ProgressWrap>
        <ProgressLabel>
          <span>{uiText('Для публікації заповнено {filled} з {total}', language, filledStats)}</span>
          <b>{filledPct}%</b>
        </ProgressLabel>
        <ProgressTrack aria-hidden="true"><div style={{ width: `${filledPct}%` }} /></ProgressTrack>
        <span>{uiText('Анкету заповнено на {filled} з {total}', language, completeness)}</span>
      </ProgressWrap>
    {/* У липкій панелі, а не в шапці: правлять поле внизу сторінки, і плашка
        вгорі була б уже за екраном. Стоїть між смугою й вкладками —
        компактний режим (`$compact`) ховає першу дитину й тоншить останню.
        Поки мережа є, незбережене спорожніє за мить після blur — плашка лише
        мигала б, тож її тоді немає (як і «Ще не надіслано» стрічки). */}
    {!browserOnline && pendingEditsCount > 0 ? (
      <PendingEditsNotice role="status" data-testid="my-profile-pending">
        {uiText('Ще не збережено: {count}. Збережеться, щойно звʼязок повернеться — навіть якщо закрити вкладку.', language, { count: pendingEditsCount })}
      </PendingEditsNotice>
    ) : null}

      {sectionNavigation}
    </StickyProgress>

    {candidate ? null : guestAuthCard}

    {candidateGuest ? <>{candidateRoleCard}{guestAuthCard}{candidateExistingDialog}</> : <RoleCard $open={rolePickerOpen} data-testid="my-profile-role-card" ref={roleCardRef}>
      <RoleSummary $open={rolePickerOpen}>
        <RoleCardTitle id="my-profile-role-title">{uiText('Хто ви', language)}</RoleCardTitle>
        {rolePickerOpen ? null : (
          <b>{rolesList.map(role => uiText(MY_PROFILE_ROLE_OPTIONS.find(option => option.value === role)?.label || role, language)).join(' · ')}</b>
        )}
        <RoleToggleButton
          type="button"
          aria-expanded={rolePickerOpen}
          aria-controls="my-profile-role-options"
          onClick={() => setRolePickerOpen(open => !open)}
        >
          {uiText(rolePickerOpen ? 'Готово' : 'Змінити', language)}
        </RoleToggleButton>
      </RoleSummary>
      {rolePickerOpen ? <>
      {/* Група з назвою: читач екрана чує «Хто ви» перед кожним чипом, а не
          голі «Агенція, прапорець». */}
      <RoleOptions id="my-profile-role-options" role="group" aria-labelledby="my-profile-role-title">
        {MY_PROFILE_ROLE_OPTIONS.map(option => (
          <RoleOption
            key={option.value}
            $active={rolesList.includes(option.value)}
            $suggested={option.value === suggestedRole}
            data-suggested={option.value === suggestedRole ? 'true' : undefined}
          >
            <input
              type="checkbox"
              checked={rolesList.includes(option.value)}
              disabled={rolesList.length === 1 && rolesList.includes(option.value)}
              onChange={() => requestUserRole(option.value)}
            />
            {rolesList.includes(option.value) ? <FaCheck size={12} aria-hidden="true" /> : null}
            {uiText(option.label, language)}
          </RoleOption>
        ))}
      </RoleOptions>
      <RoleHint>{uiText('Роль вирішує, які поля показує анкета і в якій вкладці її шукають. Змінити її можна будь-коли.', language)}</RoleHint>
      </> : null}
    </RoleCard>}

    {candidateGuest ? null : <PhotoSection as="section" id={sectionAnchorId('photo')} tabIndex={-1} aria-label={uiText('Фото', language)} ref={node => { sectionRefs.current.photo = node; }} $isFirstContent={isProfileAccessConfirmed}>
      <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>{uiText('Додайте до 5 фото. Перше — головне', language)}</p>
      <Photos
        key={userId}
        state={{ ...state, userId }}
        setState={updatePhotoState}
        loadStorage={profilePhotoSource?.uid === userId}
        photoProfile={profilePhotoSource?.profile}
        onPhotosHydrated={keepPhotoCache}
        onPhotosSaved={handleSavedPhotos}
        uploadInputId="my-profile-photo-upload"
        language={language}
        compact
        maxPhotos={5}
      />
    </PhotoSection>}


    {profileSections}



    {showInfoModal && (
      <InfoModal
        onClose={() => { if (!isClearingProfile && accountDeletion !== 'pending') setShowInfoModal(false); }}
        dialogLabelledBy={CONFIRMATION_TITLE_ID}
        fallbackFocusRef={statusBadgeRef}
        // Підтвердження режиму «лише для вподобаних» малюється тією самою
        // модалкою підтвердження, що й «Очистити анкету».
        text={showInfoModal === 'likedAudienceConfirm' || showInfoModal === 'roleChange' || showInfoModal === 'deleteAccount' ? 'delConfirm' : showInfoModal}
        confirmation={showInfoModal === 'deleteAccount' ? (
          <div data-testid="delete-account-confirm">
            <ModalTitle id={CONFIRMATION_TITLE_ID} tabIndex={-1}>{uiText('Видалити профіль назавжди?', language)}</ModalTitle>
            {accountDeletion === 'recent-login' ? (
              <ModalText>{uiText('Ви увійшли надто давно. Вийдіть, увійдіть знову й повторіть видалення — так ми певні, що це ви.', language)}</ModalText>
            ) : accountDeletion === 'protected' ? (
              <ModalText>{uiText('Цей акаунт службовий, і видалити його з застосунку не можна.', language)}</ModalText>
            ) : accountDeletion === 'unavailable' || accountDeletion === 'partial' ? (
              <>
                <ModalText>{uiText('Не вдалося видалити профіль. Спробуйте ще раз або напишіть нам на пошту з темою «Видаліть мою анкету»:', language)}</ModalText>
                <ModalText>
                  <a href={`mailto:${ACCOUNT_DELETION_EMAIL}?subject=${encodeURIComponent('Видаліть мою анкету')}`}>{ACCOUNT_DELETION_EMAIL}</a>
                </ModalText>
              </>
            ) : (
              <>
                <ModalText>
                  {uiText('Акаунт і анкету буде видалено: анкета зникне зі стрічки, пошуку й посилань. Повернути їх не вийде.', language)}
                </ModalText>
                <AccountDeletionWarning language={language} />
              </>
            )}
            {accountDeletion !== 'recent-login' && accountDeletion !== 'protected' && (
              <>
                {/* 21.12: перш ніж стерти назавжди — тихіший вихід. Опублікована
                    анкета ховається одним дотиком, неопублікованої й так ніхто
                    в стрічці не бачить — тоді досить вийти. */}
                <AccountDeletionAlternative
                  language={language}
                  isPublished={isPublished || isLikedAudience}
                  disabled={accountDeletion === 'pending'}
                  onHide={() => { setShowInfoModal(false); hideProfile(); }}
                  onExit={() => { setShowInfoModal(false); handleExit(); }}
                />
                <AccountDeletionReason
                  language={language}
                  valueRef={accountDeletionReasonRef}
                  disabled={accountDeletion === 'pending'}
                  required
                  onChosen={() => setAccountDeletionReasonChosen(true)}
                />
              </>
            )}
            <ModalActionRow>
              <ModalGhostButton type="button" data-dialog-cancel disabled={accountDeletion === 'pending'} onClick={() => setShowInfoModal(false)}>
                {uiText('Відмінити', language)}
              </ModalGhostButton>
              {accountDeletion === 'recent-login' ? (
                <ModalPrimaryButton type="button" onClick={handleExit}>
                  {uiText('Вийти й увійти знову', language)}
                </ModalPrimaryButton>
              ) : accountDeletion !== 'protected' && (
                <ModalDangerButton type="button" data-testid="delete-account-submit" disabled={accountDeletion === 'pending' || !accountDeletionReasonChosen} onClick={deleteOwnAccount}>
                  {accountDeletion === 'pending' ? uiText('Видаляємо…', language) : uiText('Видалити профіль', language)}
                </ModalDangerButton>
              )}
            </ModalActionRow>
          </div>
        ) : showInfoModal === 'roleChange' && roleChangeTarget ? (
          <div data-testid="role-change-confirm">
            <ModalTitle id={CONFIRMATION_TITLE_ID} tabIndex={-1}>
              {uiText('Ви — {role}?', language, {
                role: uiText(MY_PROFILE_ROLE_OPTIONS.find(option => option.value === roleChangeTarget)?.label || roleChangeTarget, language),
              })}
            </ModalTitle>
            <ModalText>
              {uiText('Можна замінити поточну роль або додати ще одну анкету — наприклад, якщо ви донорка й водночас працюєте агенцією. Від ролі залежать поля анкети й те, кого ви бачите в стрічці. Заповнені поля нікуди не зникають.', language)}
            </ModalText>
            <RoleChangeActions>
              <ModalPrimaryButton type="button" onClick={() => replaceUserRole(roleChangeTarget)}>
                {uiText('Замінити роль', language)}
              </ModalPrimaryButton>
              <ModalGhostButton type="button" onClick={() => addUserRole(roleChangeTarget)}>
                {uiText('Додати ще одну анкету', language)}
              </ModalGhostButton>
              <ModalGhostButton type="button" data-dialog-cancel onClick={() => { setShowInfoModal(false); setRoleChangeTarget(''); }}>
                {uiText('Відмінити', language)}
              </ModalGhostButton>
            </RoleChangeActions>
          </div>
        ) : showInfoModal === 'likedAudienceConfirm' ? (
          <div data-testid="liked-audience-confirm">
            <ModalTitle id={CONFIRMATION_TITLE_ID} tabIndex={-1}>{uiText('Показувати анкету лише тим, кого ви вподобали?', language)}</ModalTitle>
            <ModalText>
              {uiText(likedTexts.modalAfterOk, language)}
            </ModalText>
            <ModalText>
              <b>{uiText(likedTexts.modalNewcomers, language)}</b>{' '}
              {uiText(likedTexts.modalNewcomersResult, language)}
            </ModalText>
            <ModalText>
              {uiText('Тож час від часу заходьте в застосунок: перевіряйте стрічку, чи не зʼявилися нові, і вподобайте тих, кому хочете показати анкету.', language)}
            </ModalText>
            <ModalText>
              {uiText(likedTexts.modalTradeoff, language)}
            </ModalText>
            <ModalActionRow>
              <ModalGhostButton type="button" data-dialog-cancel onClick={() => setShowInfoModal(false)}>
                {uiText('Відмінити', language)}
              </ModalGhostButton>
              <ModalPrimaryButton type="button" onClick={publishToLikedAudience}>
                OK
              </ModalPrimaryButton>
            </ModalActionRow>
          </div>
        ) : clearRoleTarget ? (
          <>
            <ModalTitle id={CONFIRMATION_TITLE_ID} tabIndex={-1}>
              {uiText('Очистити дані: {role}?', language, {
                role: uiText(MY_PROFILE_ROLE_OPTIONS.find(option => option.value === clearRoleTarget)?.label || clearRoleTarget, language),
              })}
            </ModalTitle>
            <ModalText>
              {/* Остання анкета з даними забирає з собою й спільне — імʼя,
                  телефон, соцмережі (`clearsWholeProfile`), і людина мусить
                  знати це до дотику, а не побачити після. */}
              {clearsWholeProfile(clearRoleTarget)
                ? uiText('Це остання заповнена анкета: стануть порожніми всі поля, зокрема імʼя, прізвище, телефон і соцмережі, а профіль буде знято з публікації. Пошта й доступ до акаунта лишаються.', language)
                : uiText('Поля цієї анкети стануть порожніми; у агенції й клініки знімуться програми. Інші анкети, пошта й доступ до акаунта лишаються.', language)}
            </ModalText>
            <ModalActionRow>
              <ModalGhostButton type="button" data-dialog-cancel onClick={() => { setShowInfoModal(false); setClearRoleTarget(''); }}>
                {uiText('Відмінити', language)}
              </ModalGhostButton>
              <ModalDangerButton type="button" onClick={() => clearRoleFields(clearRoleTarget)}>
                {uiText('Очистити', language)}
              </ModalDangerButton>
            </ModalActionRow>
          </>
        ) : (
          <>
            <ModalTitle id={CONFIRMATION_TITLE_ID} tabIndex={-1}>{uiText('Очистити анкету?', language)}</ModalTitle>
            <ModalText>
              {uiText(
                'Усі заповнені поля стануть порожніми, а анкету буде знято з публікації. '
                + 'Пошта й доступ до акаунта лишаються.',
                language,
              )}
            </ModalText>
            <ModalActionRow>
              <ModalGhostButton
                type="button"
                data-dialog-cancel
                disabled={isClearingProfile}
                onClick={() => setShowInfoModal(false)}
              >
                {uiText('Відмінити', language)}
              </ModalGhostButton>
              <ModalDangerButton type="button" disabled={isClearingProfile} onClick={clearProfileFields}>
                {uiText(isClearingProfile ? 'Очищення…' : 'Очистити все', language)}
              </ModalDangerButton>
            </ModalActionRow>
          </>
        )}
      />
    )}

    {/* Публікація — одне місце на все, що вирішує, хто бачить анкету
        (вигляд — у коментарях до `PublishHead` і `WayCard`). «Очистити»
        питає підтвердження тією самою модалкою (`clearRoleTarget`), що й
        пункт меню «⋮». */}
    {candidateGuest ? (candidateRole ? candidateSaveCard : null) : publishCard}
    {/* Відступу під панель немає: панель ховається, щойно блок «Публікація»
        входить у кадр, а він і є низ сторінки — тож закрити собою вона нічого
        не може. Відступ у 76 px стояв під «Публікацією» порожнім місцем. */}
    {awaitingPublication && isProfileAccessConfirmed && !editingProgram && !publishCardInView ? (
      <PublishDock ref={publishDockRef} data-testid="publish-dock">
        <span>
          {missingPublishFields.length
            ? uiText('Щоб опублікувати, бракує полів: {count}', language, { count: missingPublishFields.length })
            : uiText(rolesList.length > 1 ? 'Анкету поки не видно в стрічці' : 'Обовʼязкові поля заповнено', language)}
        </span>
        <PublishDockButton type="button" $muted={dockNavigatesToPublication} onClick={publishFromDock}>
          {uiText(dockActionLabel, language)}
        </PublishDockButton>
      </PublishDock>
    ) : null}
  </Page>
  </>;
};
