// @ts-check
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-plugin-prettier/recommended';
import globals from 'globals';

export default tseslint.config(
    {
        ignores: ['dist', 'node_modules', 'prisma'],
    },

    eslint.configs.recommended,

    ...tseslint.configs.recommendedTypeChecked,

    prettier,

    {
        languageOptions: {
            parserOptions: {
                project: './tsconfig.json',
                tsconfigRootDir: import.meta.dirname,
            },
            globals: {
                ...globals.node,
                ...globals.jest,
            },
        },
    },

    {
        rules: {
            // Выключено
            '@typescript-eslint/no-explicit-any': 'off',
            '@typescript-eslint/no-unsafe-argument': 'off',
            '@typescript-eslint/no-unsafe-return': 'off',
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            '@typescript-eslint/no-unsafe-call': 'off',
            'no-console': 'off',

            // Включено

            // Запрещает вызывать асинхронные функции (запросы к БД, бэкапы) без await/return.
            // Без него сервер будет падать в фоне с ошибкой Unhandled Promise Rejection!
            '@typescript-eslint/no-floating-promises': 'error',

            // Подсвечивает забытые переменные и инъекции в конструкторах, которые тратят память.
            // Разрешаем только переменные, начинающиеся с подчеркивания (например, _error)
            '@typescript-eslint/no-unused-vars': [
                'warn',
                { argsIgnorePattern: '^_', ignoreRestSiblings: true },
            ],

            // Запрещает бессмысленный код вроде "users.length;" на отдельной строке
            '@typescript-eslint/no-unused-expressions': 'error',

            'prettier/prettier': [
                'error',
                {
                    endOfLine: 'auto',
                    tabWidth: 4,
                },
            ],
        },
    },
);
