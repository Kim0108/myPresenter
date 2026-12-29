import { fireEvent, render, screen } from "@testing-library/react-native";
import { ApiError, call } from "@/services/api/client";
import scenario from "../../../tests/service.json";
import { Login } from "./login";

jest.mock("@/services/api/client", () => ({
  ...jest.requireActual("@/services/api/client"),
  call: jest.fn(),
}));

const fill = async (values: Record<string, string>) => {
  for (const [field, value] of Object.entries(values))
    await fireEvent.changeText(screen.getByTestId(field), value);
};

test("the booth ID, its passcode and a name connect this device", async () => {
  const api = jest.mocked(call);
  api.mockResolvedValueOnce({ name: scenario.member, token: "secret", expires: 1 });
  const signedIn = jest.fn();
  await render(<Login onSignIn={signedIn} />);
  const action = screen.getByRole("button", { name: scenario.label });
  expect(action).toHaveStyle({ borderRadius: scenario.buttonRadius, minHeight: scenario.buttonHeight });
  await fill({ "access-id": "A2B", passcode: "12", name: "  " });
  await fireEvent.press(action);
  for (const text of ["Enter the 6-character access ID.", "Enter the 4-digit passcode.", "Enter your name."])
    expect(await screen.findByText(text)).toBeTruthy();
  expect(api).not.toHaveBeenCalled();
  await fill({ "access-id": " a2b-c34 ", passcode: "0042", name: ` ${scenario.member} ` });
  await fireEvent.press(action);
  expect(api).toHaveBeenCalledWith("join", {
    body: { accessId: "A2BC34", passcode: "0042", name: scenario.member },
  });
  expect(signedIn).toHaveBeenCalledWith({ name: scenario.member, token: "secret", expires: 1 });
});

test("a wrong passcode keeps every field and says what to check", async () => {
  jest.mocked(call).mockRejectedValueOnce(new ApiError(401));
  await render(<Login onSignIn={jest.fn()} />);
  await fill({ "access-id": "A2BC34", passcode: "0043", name: scenario.member });
  await fireEvent.press(screen.getByRole("button", { name: scenario.label }));
  expect(await screen.findByText("Check the access ID and passcode in myPresenter.")).toBeTruthy();
  expect(screen.getByTestId("access-id").props.value).toBe("A2BC34");
  expect(screen.getByTestId("name").props.value).toBe(scenario.member);
  expect(screen.getByTestId("connect-booth")).toBeEnabled();
});
