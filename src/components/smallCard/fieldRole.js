import { handleChange } from './actions';
const { CardChoiceButton, CardInput } = require('components/styles');

export const fieldRole = (args, legacySetUsers, legacySetState, legacySubmitOptions = {}) => {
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
  const handleSetRole = role => {
    handleChange(setUsers, setState, userData.userId, 'role', role, true, submitOptions);
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      <CardInput
        type="text"
        value={userData.role || ''}
        onChange={e => handleChange(setUsers, setState, userData.userId, 'role', e.target.value)}
        onBlur={e =>
          handleChange(
            setUsers,
            setState,
            userData.userId,
            'role',
            e.target.value,
            true,
            submitOptions,
          )
        }
        aria-label="Роль"
        style={{ width: '64px', marginRight: '4px' }}
      />
      {['ed', 'ip', 'ag', 'pp'].map(role => (
        <CardChoiceButton
          key={role}
          onClick={() => handleSetRole(role)}
          type="button"
          $active={userData.role === role}
        >
          {role}
        </CardChoiceButton>
      ))}
    </div>
  );
};
