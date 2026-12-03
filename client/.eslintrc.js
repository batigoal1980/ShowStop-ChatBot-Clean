module.exports = {
  extends: [
    'react-app',
    'react-app/jest'
  ],
  rules: {
    // Disable all ESLint rules during build
    'no-unused-vars': 'off',
    'no-dupe-keys': 'off',
    'react-hooks/exhaustive-deps': 'off',
    'default-case': 'off',
    'no-useless-escape': 'off',
    'import/no-anonymous-default-export': 'off'
  },
  // Disable ESLint during build
  ignorePatterns: ['build/**/*', 'node_modules/**/*']
};
