import * as cdk from 'aws-cdk-lib/core';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { IdentityStack } from '../lib/stacks/identity';

const ENV = { account: '123456789012', region: 'us-east-1' };

function createIdentityStack(): IdentityStack {
  const app = new cdk.App();

  // IdentityStack takes Lambda trigger functions from WorkerStack, which is
  // synthesized separately in the real app. Create minimal stand-ins here.
  const supportStack = new cdk.Stack(app, 'Support', { env: ENV });
  const preSignUp = new lambda.Function(supportStack, 'PreSignUp', {
    runtime: lambda.Runtime.NODEJS_LATEST,
    handler: 'index.handler',
    code: lambda.Code.fromInline('exports.handler = async (event) => event;'),
  });
  const postConfirmation = new lambda.Function(supportStack, 'PostConfirmation', {
    runtime: lambda.Runtime.NODEJS_LATEST,
    handler: 'index.handler',
    code: lambda.Code.fromInline('exports.handler = async (event) => event;'),
  });

  return new IdentityStack(app, 'Identity', {
    env: ENV,
    removalPolicy: cdk.RemovalPolicy.DESTROY,
    preConfirmationTriggerFunction: preSignUp,
    postConfirmationTriggerFunction: postConfirmation,
  });
}

describe('IdentityStack', () => {
  const stack = createIdentityStack();
  const template = Template.fromStack(stack);

  test('requires email verification with a 6-digit code before sign-in', () => {
    template.hasResourceProperties('AWS::Cognito::UserPool', {
      UserPoolName: 'itala',
      UsernameAttributes: ['email'],
      AutoVerifiedAttributes: ['email'],
      AdminCreateUserConfig: {
        AllowAdminCreateUserOnly: false,
      },
      VerificationMessageTemplate: {
        DefaultEmailOption: 'CONFIRM_WITH_CODE',
        EmailSubject: 'Verify your Itala email',
        EmailMessage:
          'Enter this 6-digit code to verify your email and finish creating your Itala account: {####}\n\nThis code expires after 24 hours. If you need a new one, choose Send a new code.',
      },
      EmailVerificationSubject: 'Verify your Itala email',
      EmailVerificationMessage:
        'Enter this 6-digit code to verify your email and finish creating your Itala account: {####}\n\nThis code expires after 24 hours. If you need a new one, choose Send a new code.',
    });
  });

  test('uses Cognito default email sender and no link-style template', () => {
    const userPools = template.findResources('AWS::Cognito::UserPool');
    expect(Object.keys(userPools)).toHaveLength(1);
    const userPool = Object.values(userPools)[0];
    const props = userPool.Properties;

    expect(props.EmailConfiguration).toEqual({
      EmailSendingAccount: 'COGNITO_DEFAULT',
    });
    expect(props.VerificationMessageTemplate).not.toHaveProperty(
      'EmailMessageByLink',
    );
    expect(props.VerificationMessageTemplate).not.toHaveProperty(
      'EmailSubjectByLink',
    );

    const resourceTypes = Object.values(
      template.toJSON().Resources as Record<string, { Type: string }>,
    ).map((resource) => resource.Type);
    expect(resourceTypes.some((type) => type.startsWith('AWS::SES::'))).toBe(
      false,
    );
  });

  test('keeps self sign-up, password policy, standard/custom attributes, and triggers', () => {
    const userPools = template.findResources('AWS::Cognito::UserPool');
    const props = Object.values(userPools)[0].Properties;

    expect(props.MfaConfiguration).toBe('OFF');
    expect(props.Policies.PasswordPolicy).toEqual({
      MinimumLength: 8,
      RequireLowercase: true,
      RequireUppercase: true,
      RequireNumbers: true,
      RequireSymbols: true,
    });
    expect(props.AccountRecoverySetting).toEqual({
      RecoveryMechanisms: [{ Name: 'verified_email', Priority: 1 }],
    });

    const schema = props.Schema as Array<Record<string, unknown>>;
    expect(schema).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          Name: 'email',
          Required: true,
          Mutable: true,
        }),
        expect.objectContaining({
          Name: 'first_name',
          AttributeDataType: 'String',
          Mutable: true,
          StringAttributeConstraints: { MinLength: '1', MaxLength: '50' },
        }),
        expect.objectContaining({
          Name: 'last_name',
          AttributeDataType: 'String',
          Mutable: true,
          StringAttributeConstraints: { MinLength: '1', MaxLength: '100' },
        }),
      ]),
    );

    expect(Object.keys(props.LambdaConfig).sort()).toEqual([
      'PostConfirmation',
      'PreSignUp',
    ]);
    expect(props.LambdaConfig.PreSignUp).toEqual({ 'Fn::ImportValue': expect.any(String) });
    expect(props.LambdaConfig.PostConfirmation).toEqual({
      'Fn::ImportValue': expect.any(String),
    });
  });

  test('preserves the PWA client settings', () => {
    template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      ClientName: 'itala-pwa',
      GenerateSecret: false,
      EnableTokenRevocation: true,
      PreventUserExistenceErrors: 'ENABLED',
      ExplicitAuthFlows: Match.arrayWith([
        'ALLOW_USER_PASSWORD_AUTH',
        'ALLOW_USER_SRP_AUTH',
      ]),
      AccessTokenValidity: 60,
      IdTokenValidity: 60,
      RefreshTokenValidity: 43200,
      TokenValidityUnits: {
        AccessToken: 'minutes',
        IdToken: 'minutes',
        RefreshToken: 'minutes',
      },
    });
  });
});
