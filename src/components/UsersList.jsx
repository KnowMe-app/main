import React from 'react';
import { roleCard, FadeContainer } from './styles';
import { auth, fetchUserComment, makeNewUser } from './config';
import { TopBlock } from './smallCard/renderTopBlock';
import { btnCompare } from './smallCard/btnCompare';
import { btnMore } from './smallCard/btnMore';
import { quietIconButtonStyle } from './smallCard/cardStyles';
import { renderAllFields } from './ProfileForm';
import { CardBackendExtras } from './CardBackendExtras';
// import { btnExportUsers } from './topBtns/btnExportUsers';
import StimulationSchedule from './StimulationSchedule';
import { handleSubmit as submitCardFields } from './smallCard/actions';
import { isDraftProfileRecord } from 'utils/profileRecordSource';
import { getEffectiveCycleStatus } from 'utils/cycleStatus';
import { isJsonStateCard } from 'utils/jsonProfileImport';
import { comparisonValuesForKey, currentPersonalComment } from 'utils/comparisonValues';
import { isAdminUid } from 'utils/accessLevel';
import { useCardSideDataVersion } from 'utils/cardSideDataEvents';
import { dropEntriesPresentInCard, loadListOverlayAdditions } from 'utils/listOverlayAdditions';

const EMPTY_OVERLAY_ADDITIONS = Object.freeze({});

// Доповнення редакторів у картці списку — лише адміну (`listOverlayAdditions`):
// той самий верхній блок, що й у відкритій картці, показує їх своїм кольором.
const useListOverlayAdditions = (userData, provided) => {
  const cardId = userData?.userId || '';
  const enabled = !provided && Boolean(cardId) && isAdminUid(auth.currentUser?.uid);
  const [loaded, setLoaded] = React.useState({ cardId: '', fields: EMPTY_OVERLAY_ADDITIONS });
  const version = useCardSideDataVersion(cardId);
  React.useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    loadListOverlayAdditions(cardId)
      .then(fields => { if (!cancelled) setLoaded({ cardId, fields: fields || EMPTY_OVERLAY_ADDITIONS }); })
      .catch(error => console.warn('[UsersList] overlay additions unavailable', { userId: cardId, message: error?.message }));
    return () => { cancelled = true; };
  }, [cardId, enabled, version]);
  return React.useMemo(() => {
    if (provided) return provided;
    return enabled && loaded.cardId === cardId
      ? dropEntriesPresentInCard(loaded.fields, userData)
      : EMPTY_OVERLAY_ADDITIONS;
  }, [provided, enabled, loaded, cardId, userData]);
};

const UserCard = ({
  userData,
  setUsers,
  setShowInfoModal,
  setSearch,
  setState,
  setUserIdToDelete,
  onOpenMedications,
  favoriteUsers,
  setFavoriteUsers,
  dislikeUsers,
  setDislikeUsers,
  currentFilter,
  isDateInRange,
  actions,
  // Черга пропозицій уже тримає доповнення картки й передає їх сама: друге
  // читання дало б інший знімок, ніж той, про який адмін ухвалює рішення.
  overlayFieldAdditions: providedOverlayFieldAdditions,
  describeOtherOverlayField,
}) => {
  const effectiveStatus = getEffectiveCycleStatus(userData);
  const scheduleUserData = {
    ...userData,
    cycleStatus: effectiveStatus ?? userData?.cycleStatus,
  };
  const shouldShowSchedule = ['stimulation', 'pregnant'].includes(effectiveStatus);
  const [isStimulationScheduleVisible, setIsStimulationScheduleVisible] = React.useState(false);
  const role = userData?.role || userData?.userRole;
  const overlayFieldAdditions = useListOverlayAdditions(userData, providedOverlayFieldAdditions);

  return (
    <div>
      <div style={roleCard(role)}>
        <TopBlock
          userData={userData}
          setUsers={setUsers}
          setShowInfoModal={setShowInfoModal}
          setState={setState}
          setUserIdToDelete={setUserIdToDelete}
          isFromListOfUsers={true}
          favoriteUsers={favoriteUsers}
          setFavoriteUsers={setFavoriteUsers}
          dislikeUsers={dislikeUsers}
          setDislikeUsers={setDislikeUsers}
          currentFilter={currentFilter}
          isDateInRange={isDateInRange}
          onOpenMedications={onOpenMedications}
          setSearch={setSearch}
          additionalActions={actions}
          overlayFieldAdditions={overlayFieldAdditions}
          describeOtherOverlayField={describeOtherOverlayField}
          stimulationScheduleToggle={shouldShowSchedule
            ? {
                visible: isStimulationScheduleVisible,
                onToggle: () => setIsStimulationScheduleVisible(prev => !prev),
              }
            : null}
        />
      </div>
      {shouldShowSchedule && isStimulationScheduleVisible && (
        <div style={roleCard(role)}>
          <StimulationSchedule
            userData={scheduleUserData}
            setUsers={setUsers}
            setState={setState}
            // Графік чернетки пишеться в саму чернетку: без цього
            // `StimulationSchedule` подає лише `{ userId, ...зміни }`, і
            // позначки чернетки в записі немає — правка йшла у вузли
            // готової анкети (так само, як у відкритій картці `AddNewProfile`).
            onPersistProfileUpdate={isDraftProfileRecord(scheduleUserData)
              ? (updates, removedKeys = []) => {
                  // Лише адреса чернетки й змінені поля: знімок картки несе
                  // старий графік, і другий виклик з того самого жесту (нова
                  // дата циклу після перебудови графіка) повернув би його.
                  const draftAddress = Object.fromEntries(Object.entries(scheduleUserData)
                    .filter(([key]) => key.startsWith('__profileMutation')));
                  const next = { ...draftAddress, userId: scheduleUserData.userId, ...updates };
                  removedKeys.forEach(key => delete next[key]);
                  return submitCardFields(next, 'overwrite', removedKeys).catch(() => undefined);
                }
              : undefined}
            onLastCyclePersisted={({ lastCycle, lastDelivery, needsSync }) => {
              if (!needsSync) return;
              const updates = {};
              if (lastCycle) updates.lastCycle = lastCycle;
              if (lastDelivery) updates.lastDelivery = lastDelivery;
              if (!Object.keys(updates).length) return;

              if (typeof setState === 'function') {
                setState(prev => {
                  if (!prev || prev.userId !== userData.userId) return prev;
                  return { ...prev, ...updates };
                });
              }
              if (typeof setUsers === 'function') {
                setUsers(prev => {
                  if (!prev) return prev;
                  if (Array.isArray(prev)) {
                    return prev.map(item => (item?.userId === userData.userId ? { ...item, ...updates } : item));
                  }
                  if (typeof prev === 'object') {
                    const current = prev[userData.userId];
                    if (!current) return prev;
                    return {
                      ...prev,
                      [userData.userId]: {
                        ...current,
                        ...updates,
                      },
                    };
                  }
                  return prev;
                });
              }
            }}
          />
        </div>
      )}
      <div id={userData.userId} style={{ display: 'none' }}>
        {renderAllFields(userData, '', {
          userId: userData.userId,
          setUsers,
          stateUpdater: setState,
        })}
        <CardBackendExtras cardId={userData.userId} renderFields={value => renderAllFields(value)} />
      </div>
    </div>
  );
};

const formatJsonValue = value => (
  value && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')
);

// Анкета з JSON-файлу — лише стейт. Звичайна `UserCard` тут не годиться: її
// поля й кнопки пишуть у базу за `userId`, а такого id в базі немає. Тому
// картка показує поля як є і несе одну дію — порівняння з наступною карткою
// групи, де клік по полю переносить значення в картку з бази.
// Прев'ю показує лише те, чого в знайдених картках групи ще немає: значення,
// яке вже лежить у базі, переносити нікуди, а повтор ховав би нове.
const listJsonUniqueFields = (userData, foundCards) => Object.entries(userData)
  .filter(([key]) => key !== 'userId' && !key.startsWith('_'))
  .map(([key, value]) => {
    if (!foundCards.length) return [key, formatJsonValue(value)];
    const known = new Set(foundCards.flatMap(card => comparisonValuesForKey(key, card?.[key])));
    const unique = comparisonValuesForKey(key, value).filter(item => !known.has(item));
    return [key, unique.join(', ')];
  })
  .filter(([, value]) => value !== '');

const JsonStateCard = ({ userData, foundCards = [], compareButton }) => {
  // Особиста нотатка лежить не в картці, а в `multiData/comments` — так само
  // її дочитує й таблиця порівняння. Без цього прев'ю показувало нотатку з
  // файлу «новою», хоч у базі вона вже є.
  const foundIdsKey = foundCards.map(card => card.userId).join('|');
  const [notesById, setNotesById] = React.useState({});
  React.useEffect(() => {
    const ownerId = auth.currentUser?.uid;
    const ids = foundIdsKey ? foundIdsKey.split('|') : [];
    if (!ownerId || !ids.length || userData.myComment === undefined) return undefined;
    let cancelled = false;
    Promise.all(ids.map(id => fetchUserComment(ownerId, id).catch(() => null)))
      .then(results => {
        if (cancelled) return;
        setNotesById(Object.fromEntries(ids.map((id, index) => [id, results[index]])));
      });
    return () => { cancelled = true; };
  }, [foundIdsKey, userData.myComment]);
  const cardsWithNotes = foundCards.map(card => (
    card.userId in notesById
      ? { ...card, myComment: currentPersonalComment(card.myComment, notesById[card.userId]) }
      : card
  ));
  const uniqueFields = listJsonUniqueFields(userData, cardsWithNotes);
  return (
  <div style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '12px' }}>
      <strong>з файлу #{userData._jsonGroup}</strong>
      <span style={{ background: 'var(--km-fill)', padding: '1px 6px', borderRadius: '6px' }}>не збережено</span>
    </div>
    {uniqueFields.length === 0 && (
      <div style={{ fontSize: '12px', opacity: 0.85 }}>Усі дані з файлу вже є в знайденій картці</div>
    )}
    {uniqueFields.map(([key, value]) => (
      <div key={key} style={{ fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
        <span style={{ opacity: 0.75 }}>{key}: </span>{value}
      </div>
    ))}
    <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>{compareButton}</div>
  </div>
  );
};

// Сусідні елементи з тим самим `_jsonGroup` — анкета з файлу й усе, що за
// нею знайшлось, — стоять в одній рамці.
// Групи дублікатів приходять окремою мапою, а не полем картки: картку з
// цього списку відкривають і зберігають.
const groupEntries = (entries, duplicateGroupById) => entries.reduce((groups, entry, index) => {
  const group = entry[1]?._jsonGroup ?? duplicateGroupById.get(entry[0]);
  const last = groups[groups.length - 1];
  if (group !== undefined && last && last.group === group) {
    last.items.push([...entry, index]);
  } else {
    groups.push({ group, items: [[...entry, index]] });
  }
  return groups;
}, []);

// Компонент для рендерингу списку користувачів
const UsersList = ({
  users,
  setUsers,
  setSearch,
  setState,
  setShowInfoModal,
  onOpenMedications,
  setCompare,
  onOpenComparedCard,
  setUserIdToDelete,
  favoriteUsers = {},
  setFavoriteUsers,
  dislikeUsers = {},
  setDislikeUsers,
  currentFilter,
  isDateInRange,
  onOpenMoreActions,
  // Додаток під карткою: список того, що ця людина шукала. Список належить
  // екрану, який його й читав, а не картці — картка про запити нічого не знає.
  renderCardFooter,
  // «Знайти дублікати»: `[{ ids, reasons }]` у порядку показу.
  duplicateGroups,
}) => {
  const usersRef = React.useRef(users);
  usersRef.current = users;
  const entries = Object.entries(users);
  const duplicateGroupById = React.useMemo(() => new Map(
    (duplicateGroups || []).flatMap((duplicates, index) => {
      const group = { number: index + 1, reasons: duplicates.reasons };
      return duplicates.ids.map(id => [id, group]);
    }),
  ), [duplicateGroups]);

  const handleCreate = async item => {
    const value = item?.searchVal || '';
    const searchKey = item?.searchKey || 'name';
    const searchValue = item?.searchValue || value;
    const rawSearchValue = item?.rawSearchValue || value;
    const res = await makeNewUser({ [searchKey]: searchValue }, rawSearchValue);
    if (item?._jsonGroup !== undefined) {
      // Плитка групи з файлу: нова картка стає на її місце, у ту саму рамку,
      // щоб її одразу можна було порівняти з анкетою з файлу.
      setUsers(prev => Object.entries(prev).reduce((next, [key, existingItem]) => {
        if (existingItem === item) next[res.userId] = { ...res, _jsonGroup: item._jsonGroup };
        else next[key] = existingItem;
        return next;
      }, {}));
      return;
    }
    setUsers(prev => {
      const copy = { ...prev };
      Object.entries(copy).forEach(([key, existingItem]) => {
        if (existingItem === item || (existingItem?._notFound && existingItem.searchVal === value)) {
          delete copy[key];
        }
      });
      return { ...copy, [res.userId]: res };
    });
  };

  // Порівняння ⇆ перенесло позначки: серце й «не цікаво» на обох картках.
  const syncMovedReactions = byCard => {
    const apply = kind => previous => {
      const next = { ...previous };
      Object.entries(byCard).forEach(([cardId, reactions]) => {
        if (reactions[kind]) next[cardId] = reactions[kind];
        else delete next[cardId];
      });
      return next;
    };
    setFavoriteUsers?.(apply('favorites'));
    setDislikeUsers?.(apply('dislikes'));
  };

  return (
    <div style={styles.container}>
      {groupEntries(entries, duplicateGroupById).map(({ group, items }) => {
        const rendered = items.map(([userId, userData, index]) => {
        return (
        <FadeContainer
          key={userId}
          className={`fade-in${userData._pendingRemove ? ' fade-out' : ''}`}
          // Поверхню малює сама картка; порожня заготовка й картка з файлу своєї не мають.
          style={isJsonStateCard(userData) || userData._notFound ? roleCard() : { width: '100%' }}
          onAnimationEnd={() => {
            if (userData._pendingRemove) {
              setUsers(prev => {
                const copy = { ...prev };
                delete copy[userId];
                return copy;
              });
            }
          }}
        >
          {isJsonStateCard(userData) ? (
            <JsonStateCard
              userData={userData}
              foundCards={items
                .map(([, item]) => item)
                .filter(item => !isJsonStateCard(item) && !item?._notFound)}
              compareButton={btnCompare(
                index,
                users,
                setUsers,
                setShowInfoModal,
                setCompare,
                usersRef,
                quietIconButtonStyle,
                undefined,
                onOpenComparedCard,
                syncMovedReactions,
              )}
            />
          ) : userData._notFound ? (
            <div
              style={{
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
              }}
            >
              <span>{userData.searchVal}</span>
              <svg onClick={() => handleCreate(userData)} width="40" height="40" viewBox="0 0 40 40" style={{ cursor: 'pointer' }}>
                <rect x="18" y="8" width="4" height="24" fill="currentColor" />
                <rect x="8" y="18" width="24" height="4" fill="currentColor" />
              </svg>
            </div>
          ) : (
            <UserCard
              setShowInfoModal={setShowInfoModal}
              userData={userData}
              setUsers={setUsers}
              setSearch={setSearch}
              setState={setState}
              setUserIdToDelete={setUserIdToDelete}
              onOpenMedications={onOpenMedications}
              favoriteUsers={favoriteUsers}
              setFavoriteUsers={setFavoriteUsers}
              dislikeUsers={dislikeUsers}
              setDislikeUsers={setDislikeUsers}
              currentFilter={currentFilter}
              isDateInRange={isDateInRange}
              actions={
                <>
                  {btnCompare(
                    index,
                    users,
                    setUsers,
                    setShowInfoModal,
                    setCompare,
                    usersRef,
                    quietIconButtonStyle,
                    undefined,
                    onOpenComparedCard,
                    syncMovedReactions,
                  )}
                  {btnMore(
                    userData,
                    onOpenMoreActions,
                    quietIconButtonStyle,
                  )}
                </>
              }
            />
          )}
          {typeof renderCardFooter === 'function' && renderCardFooter(userId, userData)}
        </FadeContainer>
        );
        });
        if (group === undefined) return <React.Fragment key={items[0][0]}>{rendered}</React.Fragment>;
        if (group?.reasons) {
          return (
            <div
              key={`duplicate-group-${group.number}`}
              data-testid="duplicate-group"
              style={{ width: '100%', border: '1px solid var(--km-border)', borderRadius: '14px', padding: '8px', marginBottom: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}
            >
              <div style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--km-muted)' }}>
                #{group.number} · збіг: {group.reasons.join('; ')}
              </div>
              {rendered}
            </div>
          );
        }
        const foundCount = items.filter(([, item]) => !isJsonStateCard(item) && !item?._notFound).length;
        return (
          <div
            key={`json-group-${group}`}
            style={{ border: '2px solid #7a5cc4', borderRadius: '14px', padding: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}
          >
            <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#7a5cc4' }}>
              #{group} з файлу · {foundCount ? `знайдено ${foundCount}` : 'не знайдено'}
            </div>
            {rendered}
          </div>
        );
      })}
    </div>
  );
};

// Стилі
const styles = {
  container: {
    display: 'flex',
    flexWrap: 'wrap',
  },
};

export { UsersList, UserCard };
