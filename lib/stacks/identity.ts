import {
  aws_cognito as cognito,
  aws_ssm as ssm,
  aws_lambda as lambda,
} from "aws-cdk-lib";
import * as cdk from "aws-cdk-lib/core";
import { Construct } from "constructs";

import { PARAMETER_BASE_PATH } from "../constants";

interface IdentityStackProps extends cdk.StackProps {
  removalPolicy: cdk.RemovalPolicy;
  preConfirmationTriggerFunction: lambda.Function;
  postConfirmationTriggerFunction: lambda.Function;
}

export class IdentityStack extends cdk.Stack {
  public userPool: cognito.UserPool;
  public userPoolClient: cognito.UserPoolClient;

  constructor(scope: Construct, id: string, props: IdentityStackProps) {
    super(scope, id, props);

    this.userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName: "itala",
      signInAliases: { email: true },
      selfSignUpEnabled: true,
      // AutoVerifiedAttributes: Cognito sends an email verification code on sign-up.
      // This is not auto-confirmation. The PreSignUp trigger returns the event
      // unchanged (no autoConfirmUser/autoVerifyEmail), so users stay UNCONFIRMED
      // and cannot sign in or receive tokens until they confirm the code.
      autoVerify: { email: true },
      userVerification: {
        emailStyle: cognito.VerificationEmailStyle.CODE,
        emailSubject: "Verify your Itala email",
        emailBody:
          "Enter this 6-digit code to verify your email and finish creating your Itala account: {####}\n\nThis code expires after 24 hours. If you need a new one, choose Send a new code.",
      },
      mfa: cognito.Mfa.OFF,
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
      },
      standardAttributes: {
        email: {
          required: true,
          mutable: true,
        },
      },
      customAttributes: {
        first_name: new cognito.StringAttribute({
          minLen: 1,
          maxLen: 50,
          mutable: true,
        }),
        last_name: new cognito.StringAttribute({
          minLen: 1,
          maxLen: 100,
          mutable: true,
        }),
      },
      email: cognito.UserPoolEmail.withCognito(),
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      removalPolicy: props.removalPolicy,
      lambdaTriggers: {
        preSignUp: props.preConfirmationTriggerFunction,
        postConfirmation: props.postConfirmationTriggerFunction,
      },
    });

    new ssm.StringParameter(this, "UserPoolIdParameter", {
      parameterName: `/${PARAMETER_BASE_PATH}/user-pool-id`,
      stringValue: this.userPool.userPoolId,
    });

    this.userPoolClient = this.userPool.addClient("PWAClient", {
      userPoolClientName: "itala-pwa",
      generateSecret: false,
      enableTokenRevocation: true,
      preventUserExistenceErrors: true,
      refreshTokenValidity: cdk.Duration.days(30),
      // refreshTokenRotationGracePeriod: cdk.Duration.seconds(10),
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      authFlows: { userPassword: true, userSrp: true, user: true },
    });

    new ssm.StringParameter(this, "UserPoolClientIdParameter", {
      parameterName: `/${PARAMETER_BASE_PATH}/user-pool-client-id`,
      stringValue: this.userPoolClient.userPoolClientId,
    });
  }
}
