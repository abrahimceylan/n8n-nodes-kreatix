import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class KreatixApi implements ICredentialType {
	name = 'kreatixApi';

	displayName = 'Kreatix API';

	icon: Icon = { light: 'file:../icons/kreatix.svg', dark: 'file:../icons/kreatix.dark.svg' };

	documentationUrl = 'https://kreatix.cc/settings/agent';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'kx_live_...',
			description:
				'Starts with kx_live_. Make one in Kreatix under Settings > Agent (https://kreatix.cc/settings/agent).',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.kreatix.cc/api/v1',
			url: '/me',
		},
	};
}
