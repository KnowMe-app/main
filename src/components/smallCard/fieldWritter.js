import { handleChange } from './actions';
const { CardChoiceButton, CardInput } = require('components/styles');

export const fieldWriter = (args, legacySetUsers, legacySetState, legacySubmitOptions = {}) => {
  const {
    userData,
    setUsers,
    setState,
    submitOptions = {},
  } = args && typeof args === 'object' && 'userData' in args
    ? args
    : {
        userData: args,
        setUsers: legacySetUsers,
        setState: legacySetState,
        submitOptions: legacySubmitOptions,
      };
  const handleCodeClick = code => {
    let currentWriter = userData.writer || '';
    let updatedCodes = currentWriter?.split(', ').filter(item => item !== code); // Видаляємо, якщо є
    updatedCodes = [code, ...updatedCodes]; // Додаємо код першим
    handleChange(
      setUsers,
      setState,
      userData.userId,
      'writer',
      updatedCodes.join(', '),
      true,
      submitOptions,
    );
  };
  const activeCodes = String(userData.writer || '').split(', ');

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', overflowX: 'auto' }}>
        {['IgF', 'IgTT', 'Ср', 'Срр', 'Ik', 'Т', 'V', 'W', 'ТТ', 'Ін'].map(code => (
          <CardChoiceButton
            key={code}
            type="button"
            $quiet
            $active={activeCodes.includes(code)}
            onClick={() => handleCodeClick(code)}
          >
            {code}
          </CardChoiceButton>
        ))}
      </div>
      <CardInput
        type="text"
        placeholder="Звідки контакт"
        aria-label="Звідки контакт"
        value={userData.writer || ''}
        onChange={e => handleChange(setUsers, setState, userData.userId, 'writer', e.target.value)}
        onBlur={e =>
          handleChange(
            setUsers,
            setState,
            userData.userId,
            'writer',
            e.target.value,
            true,
            submitOptions,
          )
        }
        style={{ width: '100%' }}
      />
    </>
  );
};
